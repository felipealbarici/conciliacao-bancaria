/* Tela Usuários (só para o administrador da empresa): cria o login de uma pessoa com uma senha provisória, sem
   depender de e-mail; troca a senha, muda o papel e tira o acesso. Quem faz é a função "usuarios" do Supabase
   (supabase/functions/usuarios), que confere no servidor se quem pede é administrador da empresa. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = () => window.App;
  const esc = s => A().esc(s);
  const st = { lista: [], carregando: false };
  const quando = s => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

  async function chamar(corpo) {
    const { data: { session } } = await A().sb.auth.getSession();
    if (!session) throw new Error('Entre de novo no sistema');
    const r = await fetch(CONFIG.url + '/functions/v1/usuarios', {
      method: 'POST',
      headers: { apikey: CONFIG.chave, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ empresa_id: A().db.empresa }, corpo))
    });
    let j = null; try { j = await r.json(); } catch (e) { /* sem corpo */ }
    if (!r.ok) throw new Error((j && (j.erro || j.message || j.msg)) || 'Erro ' + r.status);
    return j;
  }

  function aviso(txt, erro) {
    const el = $('uAviso');
    el.hidden = !txt; el.textContent = txt || ''; el.classList.toggle('nao', !!erro); el.classList.toggle('ok', !erro);
  }

  async function carregar() {
    if (st.carregando) return;
    st.carregando = true; $('uLendo').textContent = 'Lendo';
    try { st.lista = await chamar({ acao: 'listar' }); desenhar(); }
    catch (e) { $('uLista').innerHTML = '<div class="vazio">' + esc(e.message) + '</div>'; }
    finally { st.carregando = false; $('uLendo').textContent = ''; }
  }

  function desenhar() {
    if (!st.lista.length) { $('uLista').innerHTML = '<div class="vazio">Ninguém com acesso</div>'; return; }
    let h = '<table class="r-tab"><thead><tr><th>E-mail</th><th>Papel</th><th>Situação</th><th></th></tr></thead><tbody>';
    for (const u of st.lista) {
      const sit = !u.tem_login ? 'Sem login: crie a senha' : u.ultimo_acesso ? 'Último acesso ' + quando(u.ultimo_acesso) : 'Nunca entrou';
      h += '<tr data-email="' + esc(u.email) + '"><td>' + esc(u.email) + (u.eu ? ' <small>(você)</small>' : '') + '</td>' +
        '<td>' + (u.eu ? (u.papel === 'admin' ? 'Administrador' : 'Usuário') :
          '<select data-acao="papel"><option value="usuario"' + (u.papel !== 'admin' ? ' selected' : '') + '>Usuário</option>' +
          '<option value="admin"' + (u.papel === 'admin' ? ' selected' : '') + '>Administrador</option></select>') + '</td>' +
        '<td>' + esc(sit) + '</td>' +
        '<td class="acoes"><span class="u-senha" hidden><input type="text" autocomplete="off" placeholder="Nova senha"> ' +
        '<button class="btn" data-acao="salvar">Salvar</button> <button class="btn" data-acao="cancelar">Cancelar</button></span>' +
        '<span class="u-botoes"><button class="btn" data-acao="senha">' + (u.tem_login ? 'Trocar senha' : 'Criar senha') + '</button>' +
        (u.eu ? '' : ' <button class="btn" data-acao="tirar">Tirar acesso</button>') + '</span></td></tr>';
    }
    $('uLista').innerHTML = h + '</tbody></table>';
  }

  $('uLista').addEventListener('click', async e => {
    const b = e.target.closest('button[data-acao]'); if (!b) return;
    const tr = b.closest('tr'), email = tr.dataset.email, acao = b.dataset.acao;
    const caixa = tr.querySelector('.u-senha'), botoes = tr.querySelector('.u-botoes');
    if (acao === 'senha') { caixa.hidden = false; botoes.hidden = true; caixa.querySelector('input').focus(); return; }
    if (acao === 'cancelar') { caixa.hidden = true; botoes.hidden = false; caixa.querySelector('input').value = ''; return; }
    b.disabled = true;
    try {
      if (acao === 'salvar') {
        const senha = caixa.querySelector('input').value;
        await chamar({ acao: 'senha', email, senha });
        aviso('Senha de ' + email + ' gravada. Passe a senha para a pessoa; ela entra com o e-mail e essa senha e pode trocar em "Trocar minha senha".');
      } else if (acao === 'tirar') {
        if (!confirm('Tirar o acesso de ' + email + ' a ' + (A().db.nome || 'esta empresa') + '?')) return;
        await chamar({ acao: 'tirar', email });
        aviso('Acesso de ' + email + ' retirado.');
      }
      await carregar();
    } catch (err) { aviso(err.message, true); }
    finally { b.disabled = false; }
  });

  $('uLista').addEventListener('change', async e => {
    const s = e.target.closest('select[data-acao="papel"]'); if (!s) return;
    const email = s.closest('tr').dataset.email;
    s.disabled = true;
    try { await chamar({ acao: 'papel', email, papel: s.value }); aviso('Papel de ' + email + ' alterado.'); await carregar(); }
    catch (err) { aviso(err.message, true); await carregar(); }
  });

  $('fNovo').addEventListener('submit', async e => {
    e.preventDefault();
    const email = $('uEmail').value.trim(), senha = $('uSenha').value, papel = $('uPapel').value;
    $('uCriar').disabled = true; aviso('');
    try {
      const r = await chamar({ acao: 'criar', email, senha, papel });
      aviso((r.novo ? 'Login criado para ' : 'Login de ') + email + (r.novo ? '' : ' já existia: senha trocada e acesso dado') +
        '. Passe a senha para a pessoa; ela entra em ' + location.origin + location.pathname + ' com o e-mail e essa senha.');
      $('uEmail').value = ''; $('uSenha').value = '';
      await carregar();
    } catch (err) { aviso(err.message, true); }
    finally { $('uCriar').disabled = false; }
  });

  $('uAtualizar').addEventListener('click', carregar);

  window.Usuarios = { abrir: () => { $('uOlho').textContent = A().db.nome || ''; carregar(); } };
})();
