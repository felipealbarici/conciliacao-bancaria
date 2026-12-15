// Usuários da empresa (tela Usuários). Só quem é administrador da empresa (acessos.papel = 'admin') lista,
// cria login com senha provisória (sem e-mail: o login já nasce confirmado), troca a senha, muda o papel e tira o acesso.
// Roda no servidor do Supabase com a chave de serviço, que fica só aqui (variável do próprio Supabase), nunca na página.
// Não mexe na senha de quem também tem acesso a uma empresa em que o pedinte não é administrador.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const resp = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_SENHA = 6;
// chave secreta do projeto (modelo novo: SUPABASE_SECRET_KEYS; antigo: SUPABASE_SERVICE_ROLE_KEY), lida do ambiente do Supabase
function chaveServico(): string {
  try {
    const j = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    const k = j.default || Object.values(j)[0];
    if (k) return String(k);
  } catch (_) { /* segue para a antiga */ }
  const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!k) throw new Error('Chave de serviço não encontrada no ambiente da função');
  return k;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resp({ erro: 'Método não aceito' }, 405);
  try {
    const adm = createClient(Deno.env.get('SUPABASE_URL')!, chaveServico(),
      { auth: { persistSession: false, autoRefreshToken: false } });

    // quem pede
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: eu, error: eEu } = await adm.auth.getUser(token);
    if (eEu || !eu?.user?.email) return resp({ erro: 'Entre de novo no sistema' }, 401);
    const quem = eu.user.email.toLowerCase();

    const p = await req.json().catch(() => ({}));
    const emp = Number(p.empresa_id);
    if (!emp) return resp({ erro: 'Empresa não informada' }, 400);

    // todos os acessos (para conferir o papel de quem pede e o alcance de cada pessoa)
    const { data: acessos, error: eAc } = await adm.from('acessos').select('empresa_id,email,papel');
    if (eAc) throw eAc;
    const lista = (acessos || []).map(a => ({ ...a, orig: String(a.email), email: String(a.email).toLowerCase() }));
    // o e-mail como está gravado em acessos (para atualizar a linha certa mesmo com maiúsculas)
    const gravado = (email: string) => (lista.find(a => a.empresa_id === emp && a.email === email) || { orig: email }).orig;
    const souAdmin = (e: number) => lista.some(a => a.empresa_id === e && a.email === quem && a.papel === 'admin');
    if (!souAdmin(emp)) return resp({ erro: 'Só o administrador da empresa cuida dos usuários' }, 403);

    // logins existentes (até 1.000 por página; a empresa tem poucos)
    const usuarios: any[] = [];
    for (let pg = 1; ; pg++) {
      const { data, error } = await adm.auth.admin.listUsers({ page: pg, perPage: 1000 });
      if (error) throw error;
      usuarios.push(...data.users);
      if (data.users.length < 1000) break;
    }
    const login = (email: string) => usuarios.find(u => String(u.email || '').toLowerCase() === email);
    // só mexe na senha de quem está apenas em empresas em que o pedinte é administrador
    const posso = (email: string) => lista.filter(a => a.email === email).every(a => souAdmin(a.empresa_id));

    const acao = String(p.acao || '');
    const email = String(p.email || '').trim().toLowerCase();
    const papel = p.papel === 'admin' ? 'admin' : 'usuario';
    const senha = String(p.senha || '');

    if (acao === 'listar') {
      const daEmpresa = lista.filter(a => a.empresa_id === emp).sort((a, b) => a.email.localeCompare(b.email));
      return resp(daEmpresa.map(a => {
        const u = login(a.email);
        return { email: a.email, papel: a.papel, tem_login: !!u, confirmado: !!(u && u.email_confirmed_at),
                 ultimo_acesso: u ? u.last_sign_in_at : null, eu: a.email === quem };
      }));
    }

    if (!EMAIL.test(email)) return resp({ erro: 'E-mail inválido' }, 400);

    if (acao === 'criar' || acao === 'senha') {
      if (senha.length < MIN_SENHA) return resp({ erro: `A senha precisa ter pelo menos ${MIN_SENHA} caracteres` }, 400);
      const u = login(email);
      if (acao === 'senha' && !lista.some(a => a.empresa_id === emp && a.email === email)) return resp({ erro: 'Esta pessoa não tem acesso a esta empresa' }, 400);
      if (u && !posso(email)) return resp({ erro: 'Esta pessoa tem acesso a outra empresa: a senha dela só muda pelo administrador de lá' }, 403);
      if (acao === 'criar' && email === quem && papel !== 'admin') return resp({ erro: 'Você não pode tirar o seu próprio papel de administrador' }, 400);
      if (u) {
        const { error } = await adm.auth.admin.updateUserById(u.id, { password: senha, email_confirm: true });
        if (error) return resp({ erro: error.message }, 400);
      } else {
        const { error } = await adm.auth.admin.createUser({ email, password: senha, email_confirm: true });
        if (error) return resp({ erro: error.message }, 400);
      }
      if (acao === 'criar') {
        const { error } = await adm.from('acessos').upsert({ empresa_id: emp, email: gravado(email), papel }, { onConflict: 'empresa_id,email' });
        if (error) throw error;
      }
      return resp({ ok: true, novo: !u });
    }

    if (acao === 'papel') {
      if (email === quem) return resp({ erro: 'Você não pode mudar o seu próprio papel' }, 400);
      const { error } = await adm.from('acessos').update({ papel }).eq('empresa_id', emp).eq('email', gravado(email));
      if (error) throw error;
      return resp({ ok: true });
    }

    if (acao === 'tirar') {
      if (email === quem) return resp({ erro: 'Você não pode tirar o seu próprio acesso' }, 400);
      const { error } = await adm.from('acessos').delete().eq('empresa_id', emp).eq('email', gravado(email));
      if (error) throw error;
      return resp({ ok: true });
    }

    return resp({ erro: 'Ação desconhecida' }, 400);
  } catch (e) {
    return resp({ erro: (e as Error).message || String(e) }, 500);
  }
});
