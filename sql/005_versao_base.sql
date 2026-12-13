-- Abrir mais rápido: a tela guarda no navegador a cópia dos lançamentos e títulos e só lê de novo quando a base muda.
-- conc_versao diz a versão da base ativa (importações gravadas/desfeitas + quantidades e maior id ativo).
-- (Ler as partes dos títulos ao mesmo tempo não ganha tempo no plano gratuito: o servidor é o limite.)

create or replace function public.conc_versao(p_empresa bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if not tem_acesso(p_empresa) then return null; end if;
  select md5(coalesce((select string_agg(id || ':' || situacao || ':' || coalesce(fechada_em::text, '') || ':' || coalesce(desfeita_em::text, ''), ',' order by id)
                         from importacoes where empresa_id = p_empresa and situacao in ('gravada', 'desfeita')), '')
          || '|' || (select count(*) || ':' || coalesce(max(id), 0) from lancamentos where empresa_id = p_empresa and ativo)
          || '|' || (select count(*) || ':' || coalesce(max(id), 0) from titulos where empresa_id = p_empresa and ativo))
    into v;
  return jsonb_build_object('versao', v);
end $$;

revoke all on function public.conc_versao(bigint) from public, anon;
grant execute on function public.conc_versao(bigint) to authenticated;
