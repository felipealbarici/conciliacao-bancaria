-- Falta importar: o que a base tem de cada documento num período, para a tela dizer "falta o extrato do Bradesco da
-- L002 Polvilho de 12/12" ou "falta o contas a receber de 14/12".
--   extratos    = [[conta, de, ate]]  importações de extrato gravadas que tocam o período (de/ate = 1º e último dia com lançamento no arquivo)
--   relatorios  = [[tipo, data_relatorio, de, ate]]  relatórios gravados (a pagar, a receber, cartões, liquidadas, Cielo) do período
--                 (liquidadas e Cielo valem pelo período de/ate; os outros são a foto do dia data_relatorio)
--   provisorios = [[conta, data]]  dias do período em que a conta só tem lançamento provisório ("Últimos Lançamentos")
--   contas      = [[numero, nome, banco]];  feriados = os do cadastro
create or replace function public.faltas_base(p_empresa bigint, p_de date, p_ate date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not tem_acesso(p_empresa) then return null; end if;
  select jsonb_build_object(
    'extratos', coalesce((select jsonb_agg(jsonb_build_array(conta, de, ate) order by conta, de)
                            from importacoes where empresa_id = p_empresa and situacao = 'gravada' and conta is not null
                             and de is not null and de <= p_ate and ate >= p_de), '[]'::jsonb),
    'relatorios', coalesce((select jsonb_agg(distinct jsonb_build_array(tipo, data_relatorio, de, ate))
                              from importacoes where empresa_id = p_empresa and situacao = 'gravada' and conta is null
                               and (data_relatorio between p_de and p_ate or (de <= p_ate and ate >= p_de))), '[]'::jsonb),
    'ultimos', coalesce((select jsonb_object_agg(tipo, d) from (select tipo, max(data_relatorio) d from importacoes
                           where empresa_id = p_empresa and situacao = 'gravada' and conta is null and data_relatorio is not null group by tipo) u), '{}'::jsonb),
    'provisorios', coalesce((select jsonb_agg(jsonb_build_array(conta, data) order by conta, data) from (
                               select conta, data from lancamentos where empresa_id = p_empresa and ativo and data between p_de and p_ate
                                group by conta, data having bool_and(provisorio)) x), '[]'::jsonb),
    'contas', coalesce((select jsonb_agg(jsonb_build_array(numero, nome, banco) order by nome) from contas where empresa_id = p_empresa), '[]'::jsonb),
    'feriados', coalesce((select plano -> 'feriados' from cadastro where empresa_id = p_empresa), '[]'::jsonb))
  into r;
  return r;
end $$;

revoke all on function public.faltas_base(bigint, date, date) from public, anon;
grant execute on function public.faltas_base(bigint, date, date) to authenticated;
