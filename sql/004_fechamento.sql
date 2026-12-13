-- Fechamento do mês: fechar guarda o retrato do mês (saldos por conta, fluxo, conciliação, pendências) e trava o mês:
-- nenhuma decisão de conciliação nem importação que ponha ou tire lançamento do banco daquele mês passa até reabrir.
-- Reabrir pede motivo e fica registrado; o retrato do fechamento continua guardado.

create table if not exists public.fechamentos (
  id             bigserial primary key,
  empresa_id     bigint not null references public.empresas(id),
  mes            date   not null,                -- 1º dia do mês
  resumo         jsonb  not null,                -- retrato do mês no momento do fechamento
  fechado_por    text   not null default '',
  fechado_em     timestamptz not null default now(),
  reaberto_por   text,
  reaberto_em    timestamptz,
  motivo         text
);
create unique index if not exists fechamentos_um_por_mes on public.fechamentos (empresa_id, mes) where reaberto_em is null;
alter table public.fechamentos enable row level security;
drop policy if exists fechamentos_ler on public.fechamentos;
create policy fechamentos_ler on public.fechamentos for select using (tem_acesso(empresa_id));

create or replace function public.mes_fechado(p_empresa bigint, p_dia date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from fechamentos f where f.empresa_id = p_empresa and f.mes = date_trunc('month', p_dia)::date and f.reaberto_em is null)
$$;

create or replace function public.fechar_mes(p_empresa bigint, p_mes date, p_resumo jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_mes date := date_trunc('month', p_mes)::date;
begin
  if auth.uid() is null or not tem_acesso(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  if p_resumo is null then raise exception 'Fechamento sem retrato do mês'; end if;
  perform pg_advisory_xact_lock(p_empresa);
  if mes_fechado(p_empresa, v_mes) then raise exception 'Este mês já está fechado'; end if;
  insert into fechamentos (empresa_id, mes, resumo, fechado_por) values (p_empresa, v_mes, p_resumo, coalesce(auth.jwt() ->> 'email', ''))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'em', now());
end $$;

create or replace function public.reabrir_mes(p_empresa bigint, p_mes date, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not tem_acesso(p_empresa) then raise exception 'Sem acesso a esta empresa'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Diga por que o mês vai ser reaberto'; end if;
  update fechamentos set reaberto_em = now(), reaberto_por = coalesce(auth.jwt() ->> 'email', ''), motivo = trim(p_motivo)
   where empresa_id = p_empresa and mes = date_trunc('month', p_mes)::date and reaberto_em is null;
  if not found then raise exception 'Este mês não está fechado'; end if;
end $$;

create or replace function public.listar_fechamentos(p_empresa bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'mes', mes, 'resumo', resumo, 'fechado_por', fechado_por, 'fechado_em', fechado_em,
                                               'reaberto_por', reaberto_por, 'reaberto_em', reaberto_em, 'motivo', motivo) order by mes desc, id desc), '[]'::jsonb)
    from fechamentos where empresa_id = p_empresa and tem_acesso(p_empresa)
$$;

-- trava: decisão de lançamento de mês fechado (a chave do lançamento é conta|aaaa-mm-dd|...)
create or replace function public.trava_decisao() returns trigger
language plpgsql security definer set search_path = public as $$
declare d date;
begin
  begin d := split_part(new.chave_lan, '|', 2)::date; exception when others then return new; end;
  if mes_fechado(new.empresa_id, d) then
    raise exception 'O mês de %/% está fechado: para mudar a conciliação dele, reabra o mês na tela Fechamento', to_char(d, 'MM'), to_char(d, 'YYYY');
  end if;
  return new;
end $$;
drop trigger if exists decisoes_mes_fechado on public.decisoes;
create trigger decisoes_mes_fechado before insert or update on public.decisoes for each row execute function public.trava_decisao();

-- trava: importação (ou desfazer importação) que ponha ou tire lançamento do banco de mês fechado
create or replace function public.trava_lancamento() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.ativo is distinct from old.ativo and mes_fechado(new.empresa_id, new.data) then
    raise exception 'O extrato de %/% (conta %) está num mês fechado: para importar, reabra o mês na tela Fechamento',
      to_char(new.data, 'MM'), to_char(new.data, 'YYYY'), new.conta;
  end if;
  return new;
end $$;
drop trigger if exists lancamentos_mes_fechado on public.lancamentos;
create trigger lancamentos_mes_fechado before update of ativo on public.lancamentos for each row execute function public.trava_lancamento();

grant execute on function public.mes_fechado(bigint, date) to authenticated;
grant execute on function public.fechar_mes(bigint, date, jsonb) to authenticated;
grant execute on function public.reabrir_mes(bigint, date, text) to authenticated;
grant execute on function public.listar_fechamentos(bigint) to authenticated;
