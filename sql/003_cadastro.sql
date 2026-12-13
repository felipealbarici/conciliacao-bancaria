-- Regras e cadastros: quem tem acesso à empresa grava o cadastro (plano do caixa, regras, de-para, feriados,
-- tolerâncias, motivos, recebíveis retidos). Toda gravação guarda a versão anterior em cadastro_hist, com quem,
-- quando e o que mudou; e só grava se ninguém mudou o cadastro depois que a tela o leu (não sobrescreve o Augusto).

create table if not exists public.cadastro_hist (
  id          bigserial primary key,
  empresa_id  bigint not null references public.empresas(id),
  plano       jsonb  not null,          -- como o cadastro estava ANTES desta gravação
  o_que       text   not null default '',
  por_email   text   not null default '',
  em          timestamptz not null default now()
);
create index if not exists cadastro_hist_emp on public.cadastro_hist (empresa_id, id desc);
alter table public.cadastro_hist enable row level security;
drop policy if exists cadastro_hist_ler on public.cadastro_hist;
create policy cadastro_hist_ler on public.cadastro_hist for select using (tem_acesso(empresa_id));

-- devolve o cadastro e a marca de versão (atualizado_em) que a tela manda de volta ao gravar
create or replace function public.ler_cadastro(p_empresa bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  if auth.uid() is null or not tem_acesso(p_empresa) then raise exception 'Sem acesso'; end if;
  select plano, atualizado_em, atualizado_por into r from cadastro where empresa_id = p_empresa;
  return jsonb_build_object('plano', r.plano, 'versao', r.atualizado_em, 'por', r.atualizado_por);
end $$;

create or replace function public.salvar_cadastro(p_empresa bigint, p_plano jsonb, p_versao timestamptz, p_o_que text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; v timestamptz; quem text := coalesce(auth.jwt() ->> 'email', '');
begin
  if auth.uid() is null or not tem_acesso(p_empresa) then raise exception 'Sem acesso'; end if;
  if p_plano is null or jsonb_typeof(p_plano -> 'linhas') <> 'array' or jsonb_typeof(p_plano -> 'regras') <> 'array' then
    raise exception 'Cadastro incompleto: não gravado';
  end if;
  select plano, atualizado_em, atualizado_por into r from cadastro where empresa_id = p_empresa for update;
  if not found then raise exception 'Cadastro da empresa não encontrado'; end if;
  if r.atualizado_em is distinct from p_versao then
    raise exception 'O cadastro foi mudado por % em % depois que você abriu a tela. Clique em Atualizar e refaça a mudança.',
      r.atualizado_por, to_char(r.atualizado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI');
  end if;
  insert into cadastro_hist (empresa_id, plano, o_que, por_email) values (p_empresa, r.plano, coalesce(p_o_que, ''), quem);
  update cadastro set plano = p_plano, atualizado_em = now(), atualizado_por = quem where empresa_id = p_empresa
  returning atualizado_em into v;
  return jsonb_build_object('versao', v, 'por', quem);
end $$;

create or replace function public.historico_cadastro(p_empresa bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_array(id, o_que, por_email, em) order by id desc), '[]'::jsonb)
    from (select id, o_que, por_email, em from cadastro_hist where empresa_id = p_empresa and tem_acesso(p_empresa)
          order by id desc limit 200) h
$$;

grant execute on function public.ler_cadastro(bigint) to authenticated;
grant execute on function public.salvar_cadastro(bigint, jsonb, timestamptz, text) to authenticated;
grant execute on function public.historico_cadastro(bigint) to authenticated;
