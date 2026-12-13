-- Conciliação bancária · base de dados (fase 1: importação)
-- Multiempresa: toda linha tem empresa_id; quem entra só vê as empresas em que o e-mail dele está em "acessos".
-- O número do banco e do título nunca muda depois de gravado: só "ativo" e "saiu_por" mudam, e só pelas funções abaixo.
-- Cada importação substitui ou acrescenta linhas; nada é apagado: o que sai fica inativo, com a importação que o tirou.

-- ---------- cadastros ----------
create table if not exists public.empresas (
  id         bigint generated always as identity primary key,
  nome       text not null unique,
  criada_em  timestamptz not null default now()
);

create table if not exists public.acessos (
  empresa_id bigint not null references public.empresas(id) on delete cascade,
  email      text not null,
  papel      text not null default 'usuario' check (papel in ('admin', 'usuario')),
  primary key (empresa_id, email)
);

create table if not exists public.contas (
  empresa_id bigint not null references public.empresas(id) on delete cascade,
  numero     text not null,
  nome       text not null,
  centro     text,
  banco      text,
  primary key (empresa_id, numero)
);

create table if not exists public.parametros (
  empresa_id    bigint primary key references public.empresas(id) on delete cascade,
  horiz         int    not null default 90,
  liq_ign_cob   text[] not null default '{}',
  liq_ign_conta text[] not null default '{}'
);

-- ---------- importações ----------
create table if not exists public.importacoes (
  id             bigint generated always as identity primary key,
  empresa_id     bigint not null references public.empresas(id),
  arquivo        text not null,
  tamanho        bigint,
  tipo           text not null,
  conta          text,
  data_relatorio date,
  de             date,
  ate            date,
  linhas         int,
  novos          int,
  saidos         int,
  resumo         jsonb,
  situacao       text not null default 'gravando' check (situacao in ('gravando', 'gravada', 'desfeita', 'falhou')),
  por            uuid not null,
  por_email      text not null,
  em             timestamptz not null default now(),
  fechada_em     timestamptz,
  desfeita_em    timestamptz,
  desfeita_por   text
);
create index if not exists importacoes_empresa on public.importacoes (empresa_id, id desc);

-- ---------- lançamentos do banco ----------
create table if not exists public.lancamentos (
  id             bigint generated always as identity primary key,
  empresa_id     bigint not null references public.empresas(id),
  conta          text not null,
  data           date not null,
  historico      text not null default '',
  documento      text not null default '',
  valor          numeric(15,2) not null,
  saldo          numeric(15,2),
  provisorio     boolean not null default false,
  linha_arquivo  int,
  importacao_id  bigint not null references public.importacoes(id),
  ativo          boolean not null default false,
  saiu_por       bigint references public.importacoes(id)
);
create index if not exists lancamentos_ativos on public.lancamentos (empresa_id, conta, data) where ativo;
create index if not exists lancamentos_importacao on public.lancamentos (importacao_id);
create index if not exists lancamentos_saiu on public.lancamentos (saiu_por) where saiu_por is not null;

-- ---------- títulos do ERP (a pagar, a receber, cartões, Cielo, liquidadas) ----------
create table if not exists public.titulos (
  id             bigint generated always as identity primary key,
  empresa_id     bigint not null references public.empresas(id),
  tipo           text not null,
  data           date not null,
  documento      text not null default '',
  nome           text not null default '',
  historico      text not null default '',
  centro         text not null default '',
  conta_erp      text not null default '',
  cobranca       text not null default '',
  plano          text not null default '',
  valor          numeric(15,2) not null,
  movimento      text not null check (movimento in ('Entrada', 'Saída')),
  data_relatorio date,
  chave          text not null,
  importacao_id  bigint not null references public.importacoes(id),
  ativo          boolean not null default false,
  saiu_por       bigint references public.importacoes(id)
);
create index if not exists titulos_ativos on public.titulos (empresa_id, tipo) where ativo;
create index if not exists titulos_importacao on public.titulos (importacao_id);
create index if not exists titulos_saiu on public.titulos (saiu_por) where saiu_por is not null;

-- ---------- o número não muda ----------
create or replace function public.trava_numero() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'lancamentos' then
    if (new.empresa_id, new.conta, new.data, new.historico, new.documento, new.valor, new.saldo, new.provisorio, new.linha_arquivo, new.importacao_id)
       is distinct from
       (old.empresa_id, old.conta, old.data, old.historico, old.documento, old.valor, old.saldo, old.provisorio, old.linha_arquivo, old.importacao_id) then
      raise exception 'O lançamento do banco não pode ser alterado';
    end if;
  else
    if (new.empresa_id, new.tipo, new.data, new.documento, new.nome, new.historico, new.centro, new.conta_erp, new.cobranca, new.plano,
        new.valor, new.movimento, new.data_relatorio, new.chave, new.importacao_id)
       is distinct from
       (old.empresa_id, old.tipo, old.data, old.documento, old.nome, old.historico, old.centro, old.conta_erp, old.cobranca, old.plano,
        old.valor, old.movimento, old.data_relatorio, old.chave, old.importacao_id) then
      raise exception 'O título importado não pode ser alterado';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trava_numero on public.lancamentos;
create trigger trava_numero before update on public.lancamentos for each row execute function public.trava_numero();
drop trigger if exists trava_numero on public.titulos;
create trigger trava_numero before update on public.titulos for each row execute function public.trava_numero();

-- ---------- acesso ----------
create or replace function public.tem_acesso(p_empresa bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from acessos a
                 where a.empresa_id = p_empresa
                   and lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;

alter table public.empresas    enable row level security;
alter table public.acessos     enable row level security;
alter table public.contas      enable row level security;
alter table public.parametros  enable row level security;
alter table public.importacoes enable row level security;
alter table public.lancamentos enable row level security;
alter table public.titulos     enable row level security;

drop policy if exists ver on public.empresas;
create policy ver on public.empresas    for select to authenticated using (public.tem_acesso(id));
drop policy if exists ver on public.acessos;
create policy ver on public.acessos     for select to authenticated using (lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists ver on public.contas;
create policy ver on public.contas      for select to authenticated using (public.tem_acesso(empresa_id));
drop policy if exists ver on public.parametros;
create policy ver on public.parametros  for select to authenticated using (public.tem_acesso(empresa_id));
drop policy if exists ver on public.importacoes;
create policy ver on public.importacoes for select to authenticated using (public.tem_acesso(empresa_id));
drop policy if exists ver on public.lancamentos;
create policy ver on public.lancamentos for select to authenticated using (public.tem_acesso(empresa_id));
drop policy if exists ver on public.titulos;
create policy ver on public.titulos     for select to authenticated using (public.tem_acesso(empresa_id));

-- linhas novas só entram inativas, dentro de uma importação aberta pela própria pessoa
drop policy if exists incluir on public.lancamentos;
create policy incluir on public.lancamentos for insert to authenticated with check (
  public.tem_acesso(empresa_id) and not ativo and saiu_por is null
  and exists (select 1 from public.importacoes i where i.id = importacao_id and i.empresa_id = lancamentos.empresa_id
              and i.situacao = 'gravando' and i.por = auth.uid()));
drop policy if exists incluir on public.titulos;
create policy incluir on public.titulos for insert to authenticated with check (
  public.tem_acesso(empresa_id) and not ativo and saiu_por is null
  and exists (select 1 from public.importacoes i where i.id = importacao_id and i.empresa_id = titulos.empresa_id
              and i.situacao = 'gravando' and i.por = auth.uid()));

revoke all on public.empresas, public.acessos, public.contas, public.parametros, public.importacoes, public.lancamentos, public.titulos from anon;
revoke insert, update, delete, truncate on public.empresas, public.acessos, public.contas, public.parametros, public.importacoes from authenticated;
revoke update, delete, truncate on public.lancamentos, public.titulos from authenticated;
grant select on public.empresas, public.acessos, public.contas, public.parametros, public.importacoes to authenticated;
grant select, insert on public.lancamentos, public.titulos to authenticated;

-- ---------- funções da importação ----------
create or replace function public.abrir_importacao(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_emp bigint := (p ->> 'empresa_id')::bigint; v_id bigint;
begin
  if auth.uid() is null or not tem_acesso(v_emp) then raise exception 'Sem acesso a esta empresa'; end if;
  insert into importacoes (empresa_id, arquivo, tamanho, tipo, conta, data_relatorio, de, ate, linhas, resumo, por, por_email)
  values (v_emp, p ->> 'arquivo', nullif(p ->> 'tamanho', '')::bigint, p ->> 'tipo', nullif(p ->> 'conta', ''),
          nullif(p ->> 'data_relatorio', '')::date, nullif(p ->> 'de', '')::date, nullif(p ->> 'ate', '')::date,
          nullif(p ->> 'linhas', '')::int, p -> 'resumo', auth.uid(), coalesce(auth.jwt() ->> 'email', ''))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.fechar_importacao(p_id bigint, p_fora_lan bigint[], p_fora_tit bigint[], p_novos_lan int, p_novos_tit int)
returns void language plpgsql security definer set search_path = public as $$
declare i importacoes; n int;
begin
  select * into i from importacoes where id = p_id;
  if not found or i.por is distinct from auth.uid() or i.situacao <> 'gravando' then raise exception 'Importação não encontrada'; end if;
  perform pg_advisory_xact_lock(i.empresa_id);
  if exists (select 1 from importacoes x where x.empresa_id = i.empresa_id and x.id <> i.id
             and (x.fechada_em > i.em or x.desfeita_em > i.em)) then
    raise exception 'A base mudou enquanto este arquivo era gravado: importe de novo';
  end if;
  select count(*) into n from lancamentos where importacao_id = p_id;
  if n <> coalesce(p_novos_lan, 0) then raise exception 'Gravação incompleta: % de % lançamentos', n, p_novos_lan; end if;
  select count(*) into n from titulos where importacao_id = p_id;
  if n <> coalesce(p_novos_tit, 0) then raise exception 'Gravação incompleta: % de % títulos', n, p_novos_tit; end if;
  update lancamentos set ativo = false, saiu_por = p_id where id = any (coalesce(p_fora_lan, '{}')) and empresa_id = i.empresa_id and ativo;
  get diagnostics n = row_count;
  if n <> coalesce(cardinality(p_fora_lan), 0) then raise exception 'A base mudou enquanto este arquivo era gravado: importe de novo'; end if;
  update titulos set ativo = false, saiu_por = p_id where id = any (coalesce(p_fora_tit, '{}')) and empresa_id = i.empresa_id and ativo;
  get diagnostics n = row_count;
  if n <> coalesce(cardinality(p_fora_tit), 0) then raise exception 'A base mudou enquanto este arquivo era gravado: importe de novo'; end if;
  update lancamentos set ativo = true where importacao_id = p_id;
  update titulos set ativo = true where importacao_id = p_id;
  update importacoes set situacao = 'gravada', fechada_em = clock_timestamp(),
         novos = coalesce(p_novos_lan, 0) + coalesce(p_novos_tit, 0),
         saidos = coalesce(cardinality(p_fora_lan), 0) + coalesce(cardinality(p_fora_tit), 0)
   where id = p_id;
end $$;

-- gravação que falhou no meio: as linhas inativas da importação saem e ela fica registrada como "falhou"
create or replace function public.cancelar_importacao(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare i importacoes;
begin
  select * into i from importacoes where id = p_id;
  if not found or i.por is distinct from auth.uid() or i.situacao <> 'gravando' then return; end if;
  delete from lancamentos where importacao_id = p_id and not ativo;
  delete from titulos where importacao_id = p_id and not ativo;
  update importacoes set situacao = 'falhou' where id = p_id;
end $$;

-- desfaz só a última importação gravada da empresa: o que ela trouxe fica inativo e o que ela tirou volta
create or replace function public.desfazer_importacao(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare i importacoes;
begin
  select * into i from importacoes where id = p_id;
  if not found or not tem_acesso(i.empresa_id) or i.situacao <> 'gravada' then raise exception 'Importação não encontrada'; end if;
  perform pg_advisory_xact_lock(i.empresa_id);
  if exists (select 1 from importacoes x where x.empresa_id = i.empresa_id and x.situacao = 'gravada' and x.fechada_em > i.fechada_em) then
    raise exception 'Só a última importação pode ser desfeita';
  end if;
  update lancamentos set ativo = false where importacao_id = p_id and ativo;
  update titulos set ativo = false where importacao_id = p_id and ativo;
  update lancamentos set ativo = true, saiu_por = null where saiu_por = p_id;
  update titulos set ativo = true, saiu_por = null where saiu_por = p_id;
  update importacoes set situacao = 'desfeita', desfeita_em = clock_timestamp(), desfeita_por = coalesce(auth.jwt() ->> 'email', '')
   where id = p_id;
end $$;

-- ---------- leituras da base ativa (uma resposta só, sem o limite de linhas da API) ----------
-- o acesso é conferido uma vez, no começo (por linha, a leitura de 13 mil títulos passava dos 8 s da API)
create or replace function public.base_lancamentos(p_empresa bigint, p_conta text) returns jsonb
language plpgsql stable security definer set search_path = public set work_mem = '64MB' as $$
declare r jsonb;
begin
  if not tem_acesso(p_empresa) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_array(id, data, historico, documento, valor, saldo, provisorio, linha_arquivo) order by id), '[]'::jsonb) into r
    from lancamentos
   where empresa_id = p_empresa and conta = p_conta and ativo;
  return r;
end $$;

create or replace function public.base_titulos(p_empresa bigint, p_tipos text[]) returns jsonb
language plpgsql stable security definer set search_path = public set work_mem = '64MB' as $$
declare r jsonb;
begin
  if not tem_acesso(p_empresa) then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_array(id, tipo, chave, data, valor) order by id), '[]'::jsonb) into r
    from titulos
   where empresa_id = p_empresa and tipo = any (p_tipos) and ativo;
  return r;
end $$;

create or replace function public.inicio_extratos(p_empresa bigint) returns date
language plpgsql stable security definer set search_path = public as $$
begin
  if not tem_acesso(p_empresa) then return null; end if;
  return (select min(data) from lancamentos where empresa_id = p_empresa and ativo);
end $$;

-- extratos do último mês com movimento, para o painel e o mapa conta x dia
create or replace function public.extratos_mes(p_empresa bigint) returns jsonb
language plpgsql stable security definer set search_path = public set work_mem = '64MB' as $$
declare v_ini date; r jsonb;
begin
  if not tem_acesso(p_empresa) then return '[]'::jsonb; end if;
  select date_trunc('month', max(data))::date into v_ini from lancamentos where empresa_id = p_empresa and ativo;
  select coalesce(jsonb_agg(jsonb_build_array(l.conta, l.data, l.valor, l.saldo, l.provisorio) order by l.conta, l.data, l.id), '[]'::jsonb) into r
    from lancamentos l
   where l.empresa_id = p_empresa and l.ativo and l.data >= v_ini - 1;
  return r;
end $$;

revoke all on function public.tem_acesso(bigint), public.abrir_importacao(jsonb),
  public.fechar_importacao(bigint, bigint[], bigint[], int, int), public.cancelar_importacao(bigint),
  public.desfazer_importacao(bigint), public.base_lancamentos(bigint, text), public.base_titulos(bigint, text[]),
  public.inicio_extratos(bigint), public.extratos_mes(bigint), public.trava_numero() from public, anon;
grant execute on function public.tem_acesso(bigint), public.abrir_importacao(jsonb),
  public.fechar_importacao(bigint, bigint[], bigint[], int, int), public.cancelar_importacao(bigint),
  public.desfazer_importacao(bigint), public.base_lancamentos(bigint, text), public.base_titulos(bigint, text[]),
  public.inicio_extratos(bigint), public.extratos_mes(bigint) to authenticated;
