-- Tela Usuários: a função "usuarios" do Supabase (supabase/functions/usuarios) roda no servidor com a chave secreta
-- (papel service_role) e lê e grava a tabela acessos. Este projeto não deu ao service_role, por padrão, permissão nas
-- tabelas novas; a permissão vai só para acessos. Quem usa a página continua sem poder gravar em acessos (001).
grant select, insert, update, delete on public.acessos to service_role;
