-- Conciliação bancária · base de dados (fase 2: Conciliar)
-- cadastro: plano do caixa, de-para, feriados, tolerâncias, regras e aprendido de cada empresa (o que a aba Plano e regras tinha)
-- decisoes: o que alguém decidiu à mão sobre um lançamento do banco (casou, aceitou a diferença, classificou, separou).
--           A decisão é presa à chave do lançamento (conta|data|documento|histórico|valor#ocorrência), que sobrevive à troca
--           do extrato diário pelo mensal. Nada é apagado: desfazer marca a decisão como desfeita.

create table if not exists public.cadastro (
  empresa_id    bigint primary key references public.empresas(id) on delete cascade,
  plano         jsonb not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por text not null default ''
);

create table if not exists public.decisoes (
  id          bigint generated always as identity primary key,
  empresa_id  bigint not null references public.empresas(id),
  chave_lan   text not null,
  dec         text not null,
  tid         text not null default '',
  linha       text not null default '',
  centro      text not null default '',
  obs         text not null default '',
  por_email   text not null default '',
  em          timestamptz not null default now(),
  desfeita_em timestamptz,
  desfeita_por text
);
create unique index if not exists decisoes_viva on public.decisoes (empresa_id, chave_lan) where desfeita_em is null;

alter table public.cadastro enable row level security;
alter table public.decisoes enable row level security;
drop policy if exists ver on public.cadastro;
create policy ver on public.cadastro for select to authenticated using (public.tem_acesso(empresa_id));
drop policy if exists ver on public.decisoes;
create policy ver on public.decisoes for select to authenticated using (public.tem_acesso(empresa_id));
revoke all on public.cadastro, public.decisoes from anon;
revoke insert, update, delete, truncate on public.cadastro, public.decisoes from authenticated;
grant select on public.cadastro, public.decisoes to authenticated;

-- ---------- leituras para o motor ----------
create or replace function public.conc_lancamentos(p_empresa bigint) returns jsonb
language plpgsql stable security definer set search_path = public set work_mem = '64MB' as $$
declare r jsonb;
begin
  if not tem_acesso(p_empresa) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_array(id, conta, data, historico, documento, valor, saldo) order by id), '[]'::jsonb) into r
    from lancamentos where empresa_id = p_empresa and ativo;
  return r;
end $$;

-- em páginas de até 15 mil títulos (os cartões passam de 40 mil: uma resposta só chegaria perto dos 8 s da API)
drop function if exists public.conc_titulos(bigint, text);
create or replace function public.conc_titulos(p_empresa bigint, p_depois bigint) returns jsonb
language plpgsql stable security definer set search_path = public set work_mem = '64MB' as $$
declare r jsonb;
begin
  if not tem_acesso(p_empresa) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_array(id, chave, tipo, data, documento, nome, historico, conta_erp, cobranca, plano, valor, movimento) order by id), '[]'::jsonb) into r
    from (select * from titulos where empresa_id = p_empresa and ativo and id > p_depois order by id limit 15000) t;
  return r;
end $$;
create index if not exists titulos_ativos_id on public.titulos (empresa_id, id) where ativo;

create or replace function public.conc_decisoes(p_empresa bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not tem_acesso(p_empresa) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_array(chave_lan, dec, tid, linha, centro, obs, por_email, em) order by id), '[]'::jsonb) into r
    from decisoes where empresa_id = p_empresa and desfeita_em is null;
  return r;
end $$;

-- ---------- decidir e desfazer ----------
create or replace function public.decidir(p_empresa bigint, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_email text := coalesce(auth.jwt() ->> 'email', '');
begin
  if auth.uid() is null or not tem_acesso(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  if coalesce(p ->> 'chave_lan', '') = '' or coalesce(p ->> 'dec', '') = '' then raise exception 'Decisão incompleta'; end if;
  if not (p ->> 'dec' in ('Casado à mão', 'Diferença aceita', 'Classificado à mão') or p ->> 'dec' like 'Separado de: %') then
    raise exception 'Decisão desconhecida';
  end if;
  update decisoes set desfeita_em = clock_timestamp(), desfeita_por = v_email
   where empresa_id = p_empresa and chave_lan = p ->> 'chave_lan' and desfeita_em is null;
  insert into decisoes (empresa_id, chave_lan, dec, tid, linha, centro, obs, por_email)
  values (p_empresa, p ->> 'chave_lan', p ->> 'dec', coalesce(p ->> 'tid', ''), coalesce(p ->> 'linha', ''),
          coalesce(p ->> 'centro', ''), coalesce(p ->> 'obs', ''), v_email);
end $$;

create or replace function public.desfazer_decisao(p_empresa bigint, p_chave text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not tem_acesso(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  update decisoes set desfeita_em = clock_timestamp(), desfeita_por = coalesce(auth.jwt() ->> 'email', '')
   where empresa_id = p_empresa and chave_lan = p_chave and desfeita_em is null;
end $$;

-- ---------- trazer da planilha (só admin): cadastro e decisões com o autor e a data originais ----------
create or replace function public.eh_admin(p_empresa bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from acessos a where a.empresa_id = p_empresa and a.papel = 'admin'
                 and lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;

create or replace function public.importar_cadastro(p_empresa bigint, p_plano jsonb, p_origem text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not eh_admin(p_empresa) then raise exception 'Só o administrador'; end if;
  insert into cadastro (empresa_id, plano, atualizado_por) values (p_empresa, p_plano, p_origem)
  on conflict (empresa_id) do update set plano = excluded.plano, atualizado_em = now(), atualizado_por = excluded.atualizado_por;
end $$;

-- p = [[chave_lan, dec, tid, linha, centro, obs, por_email, em]]; não mexe no que já tem decisão viva
create or replace function public.importar_decisoes(p_empresa bigint, p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null or not eh_admin(p_empresa) then raise exception 'Só o administrador'; end if;
  insert into decisoes (empresa_id, chave_lan, dec, tid, linha, centro, obs, por_email, em)
  select p_empresa, x ->> 0, x ->> 1, coalesce(x ->> 2, ''), coalesce(x ->> 3, ''), coalesce(x ->> 4, ''), coalesce(x ->> 5, ''),
         coalesce(x ->> 6, ''), coalesce(nullif(x ->> 7, '')::timestamptz, now())
    from jsonb_array_elements(p) x
   where not exists (select 1 from decisoes d where d.empresa_id = p_empresa and d.chave_lan = x ->> 0 and d.desfeita_em is null);
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.conc_lancamentos(bigint), public.conc_titulos(bigint, bigint), public.conc_decisoes(bigint),
  public.decidir(bigint, jsonb), public.desfazer_decisao(bigint, text), public.eh_admin(bigint),
  public.importar_cadastro(bigint, jsonb, text), public.importar_decisoes(bigint, jsonb) from public, anon;
grant execute on function public.conc_lancamentos(bigint), public.conc_titulos(bigint, bigint), public.conc_decisoes(bigint),
  public.decidir(bigint, jsonb), public.desfazer_decisao(bigint, text), public.eh_admin(bigint),
  public.importar_cadastro(bigint, jsonb, text), public.importar_decisoes(bigint, jsonb) to authenticated;
