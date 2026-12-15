/* Painel e importação. Os arquivos são lidos no navegador; "Gravar" leva para a base (Supabase), com login por pessoa. */
(function () {
  'use strict';
  const EMPRESA = 'Scario';
  const $ = id => document.getElementById(id);
  const estado = { arquivos: [], vistos: new Set(), gravando: false };
  const sb = window.supabase.createClient(CONFIG.url, CONFIG.chave, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const db = { empresa: null, contas: {}, cfg: {} };
  // link do convite ou de troca de senha: a pessoa define a senha antes de entrar
  let novaSenha = /type=(invite|recovery)/.test(location.hash);
  let trocando = false;   // "Trocar minha senha", com a pessoa já dentro do sistema

  const brl = v => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const inteiro = v => (v || 0).toLocaleString('pt-BR');
  const mi = v => {
    const a = Math.abs(v);
    return (v < 0 ? '−' : '') + 'R$ ' + (a >= 1e6 ? (a / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' mi' : brl(a));
  };
  const dm = s => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '');
  const dma = s => (s ? dm(s) + '/' + s.slice(0, 4) : '—');
  const quando = s => { if (!s) return ''; const d = new Date(s); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  $('empresa').textContent = EMPRESA;
  $('olho').textContent = EMPRESA;
  $('lEmpresa').textContent = EMPRESA;

  /* ---------- login ---------- */
  function telaLogin(modo, erro) {
    $('login').hidden = !modo;
    if (!modo) return;
    const nova = modo === 'nova';
    $('cEmail').hidden = nova; $('cSenha').hidden = nova; $('lEsqueci').hidden = nova; $('cNova').hidden = !nova;
    $('lEntrar').textContent = nova ? 'Salvar' : 'Entrar';
    $('lCancelar').hidden = !(nova && trocando);
    $('lErro').textContent = erro || '';
    (nova ? $('lNova') : $('lEmail')).focus();
  }

  $('fLogin').addEventListener('submit', async e => {
    e.preventDefault();
    $('lErro').textContent = '';
    $('lEntrar').disabled = true;
    try {
      if (!$('cNova').hidden) {
        const senha = $('lNova').value;
        if (senha.length < 8) { $('lErro').textContent = 'Mínimo de 8 caracteres'; return; }
        const { error } = await sb.auth.updateUser({ password: senha });
        if (error) { $('lErro').textContent = error.message; return; }
        novaSenha = false; $('lNova').value = '';
        if (trocando) { trocando = false; telaLogin(null); alert('Senha trocada. Na próxima vez, entre com a senha nova.'); return; }
        history.replaceState(null, '', location.pathname);
        await entrar();
      } else {
        const { error } = await sb.auth.signInWithPassword({ email: $('lEmail').value.trim(), password: $('lSenha').value });
        $('lSenha').value = '';
        if (error) { $('lErro').textContent = 'E-mail ou senha inválidos'; return; }
        await entrar();
      }
    } finally { $('lEntrar').disabled = false; }
  });

  $('lEsqueci').addEventListener('click', async () => {
    const email = $('lEmail').value.trim();
    if (!email) { $('lErro').textContent = 'Informe o e-mail'; $('lEmail').focus(); return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    $('lErro').textContent = error ? error.message : 'Link enviado para ' + email;
  });

  $('btMinhaSenha').addEventListener('click', () => { trocando = true; telaLogin('nova'); });
  $('lCancelar').addEventListener('click', () => { trocando = false; $('lNova').value = ''; telaLogin(null); });

  $('btSair').addEventListener('click', async () => { if (window.Copia) Copia.apagar(); await sb.auth.signOut(); location.reload(); });

  sb.auth.onAuthStateChange(evt => { if (evt === 'PASSWORD_RECOVERY') { novaSenha = true; telaLogin('nova'); } });

  async function entrar() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return telaLogin('entrar');
    if (novaSenha) return telaLogin('nova');
    const { data: emp, error } = await sb.from('empresas').select('id,nome').eq('nome', EMPRESA).maybeSingle();
    if (error || !emp) { await sb.auth.signOut(); return telaLogin('entrar', 'Sem acesso a ' + EMPRESA); }
    db.empresa = emp.id; db.nome = emp.nome;
    const [c, p, eu] = await Promise.all([
      sb.from('contas').select('numero,nome').eq('empresa_id', emp.id),
      sb.from('parametros').select('horiz,liq_ign_cob,liq_ign_conta').eq('empresa_id', emp.id).maybeSingle(),
      sb.from('acessos').select('papel').eq('empresa_id', emp.id).maybeSingle()   // pelo RLS, só a linha da própria pessoa
    ]);
    db.papel = eu.data ? eu.data.papel : 'usuario';
    $('navUsuarios').hidden = db.papel !== 'admin';
    db.contas = {}; for (const x of c.data || []) db.contas[x.numero] = x.nome;
    db.cfg = p.data ? { horiz: p.data.horiz, liqIgnCob: p.data.liq_ign_cob, liqIgnConta: p.data.liq_ign_conta } : { horiz: 0, liqIgnCob: [], liqIgnConta: [] };
    $('usuario').textContent = session.user.email; $('btSair').hidden = false; $('btMinhaSenha').hidden = false;
    telaLogin(null);
    desenhar();
    tela();
    await Promise.all([painel(), historico()]);
  }

  /* ---------- base (Supabase) ---------- */
  const rpc = async (f, args) => { const { data, error } = await sb.rpc(f, args); if (error) throw new Error(error.message); return data; };
  Object.assign(db, {
    inicio: async () => (await rpc('inicio_extratos', { p_empresa: db.empresa })) || '',
    baseLan: conta => rpc('base_lancamentos', { p_empresa: db.empresa, p_conta: conta }),
    baseTit: tipos => rpc('base_titulos', { p_empresa: db.empresa, p_tipos: tipos }),
    abrir: meta => rpc('abrir_importacao', { p: meta }),
    inserir: async (tabela, linhas) => { const { error } = await sb.from(tabela).insert(linhas); if (error) throw new Error(error.message); },
    fechar: (id, fl, ft, nl, nt) => rpc('fechar_importacao', { p_id: id, p_fora_lan: fl, p_fora_tit: ft, p_novos_lan: nl, p_novos_tit: nt }),
    cancelar: id => rpc('cancelar_importacao', { p_id: id })
  });
  // aviso no canto da tela: confirma o que foi gravado (some sozinho; erro fica até clicar)
  let tToast = 0;
  function aviso(titulo, texto, erro) {
    const t = $('toast');
    t.className = 'toast' + (erro ? ' erro' : '');
    t.innerHTML = '<b>' + esc(titulo) + '</b>' + esc(texto || '');
    t.hidden = false;
    clearTimeout(tToast);
    if (!erro) tToast = setTimeout(() => { t.hidden = true; }, 7000);
  }
  $('toast').addEventListener('click', () => { $('toast').hidden = true; });
  window.App = { sb, db, rpc, esc, brl, mi, dm, dma, quando, inteiro, aviso };

  /* ---------- telas do menu ---------- */
  function tela() {
    const t = ({ '#conciliar': 'conciliar', '#fluxo': 'fluxo', '#regras': 'regras', '#fechamento': 'fechamento', '#usuarios': 'usuarios' })[location.hash] || 'painel';
    $('vPainel').hidden = t !== 'painel'; $('vConciliar').hidden = t !== 'conciliar'; $('vFluxo').hidden = t !== 'fluxo'; $('vRegras').hidden = t !== 'regras'; $('vFechamento').hidden = t !== 'fechamento'; $('vUsuarios').hidden = t !== 'usuarios';
    document.querySelectorAll('.nav a[data-tela]').forEach(a => a.classList.toggle('atual', a.dataset.tela === t));
    if (t === 'conciliar' && db.empresa && window.Conciliar) Conciliar.abrir();
    if (t === 'fluxo' && db.empresa && window.Fluxo && Fluxo.tela) Fluxo.tela.abrir();
    if (t === 'regras' && db.empresa && window.Regras) Regras.abrir();
    if (t === 'fechamento' && db.empresa && window.Fechamento) Fechamento.abrir();
    if (t === 'usuarios' && db.empresa && window.Usuarios) Usuarios.abrir();
  }
  window.addEventListener('hashchange', tela);

  /* ---------- leitura (em segundo plano quando o navegador permite) ---------- */
  let trabalhador = null;
  function noTrabalhador(msg, direto) {
    return new Promise(resolve => {
      const semTrab = () => resolve(direto());
      if (location.protocol === 'file:') return setTimeout(semTrab, 0);
      try {
        if (!trabalhador) trabalhador = new Worker('js/trabalhador.js');
        trabalhador.onmessage = e => resolve(e.data);
        trabalhador.onerror = () => { trabalhador = null; semTrab(); };
        trabalhador.postMessage(msg);
      } catch (e) { semTrab(); }
    });
  }
  const lerArquivo = u8 => noTrabalhador({ u8 }, () => Leitores.ler(XLSX, u8));
  const lerRegistros = (u8, ctx) => noTrabalhador({ u8, ctx }, () => Leitores.registros(XLSX, u8, ctx));

  async function receber(lista) {
    if (estado.gravando) return;
    const arqs = [...lista];
    let i = 0;
    for (const f of arqs) {
      i++;
      const chave = f.name + '|' + f.size;
      // o mesmo arquivo escolhido de novo volta para gravar (sem ler outra vez)
      const ja = estado.vistos.has(chave) && estado.arquivos.find(a => a.arquivo === f.name && a.file.size === f.size);
      if (ja) { ja.file = f; ja.base = null; estado.arquivos = estado.arquivos.filter(a => a !== ja).concat(ja); desenhar(); continue; }
      $('lendo').textContent = i + ' / ' + arqs.length;
      const res = await lerArquivo(new Uint8Array(await f.arrayBuffer()));
      estado.vistos.add(chave);
      estado.arquivos.push({ arquivo: f.name, res, file: f, base: null });
      desenhar();
    }
    $('lendo').textContent = '';
  }

  /* ---------- gravar ---------- */
  async function gravar() {
    const validos = estado.arquivos.filter(a => a.res.tipo !== 'desconhecido' && !(a.base && (a.base.situacao === 'gravado' || a.base.situacao === 'igual')));
    if (!validos.length || !db.empresa) return;
    estado.gravando = true; desenhar();
    const porNome = new Map(validos.map(a => [a.arquivo, a]));
    const arqs = validos.map(a => ({ nome: a.arquivo, tamanho: a.file.size, modificado: a.file.lastModified, tipo: a.res.tipo, tipoNome: a.res.nome, file: a.file }));
    let n = 0;
    $('avisoGravar').hidden = true;
    try {
      await Gravar.gravar(arqs, db,
        async (arq, ctx) => lerRegistros(new Uint8Array(await arq.file.arrayBuffer()), ctx),
        (arq, r) => { n++; $('lendo').textContent = n + ' / ' + arqs.length; porNome.get(arq.nome).base = r; desenhar(); });
    } catch (e) {
      validos.forEach(a => { if (!a.base) a.base = { situacao: 'erro', obs: e.message }; });
    } finally {
      const r = validos.map(a => a.base || {}), ok = r.filter(b => b.situacao === 'gravado'), ig = r.filter(b => b.situacao === 'igual');
      const er = r.length - ok.length - ig.length, novos = ok.reduce((s, b) => s + (b.novos || 0), 0);
      const av = $('avisoGravar');
      av.className = 'aviso-gravar ' + (er ? 'er' : 'ok');
      av.innerHTML = (er ? '<b>Não gravado · ' + er + '</b>' : '<b>Gravado</b>') + '<span>' + ok.length + ' arquivo(s) · ' + inteiro(novos) + ' linhas novas</span>' +
        (ig.length ? '<span>' + ig.length + ' já na base</span>' : '') + '<a href="#conciliar">Conciliar</a>';
      av.hidden = false;
      av.scrollIntoView({ behavior: 'smooth', block: 'center' });
      aviso(er ? 'Não gravado' : 'Gravado',
        (er ? er + ' arquivo(s) com erro · ' : '') + ok.length + ' arquivo(s) gravado(s) · ' + inteiro(novos) + ' linhas novas' +
        (ig.length ? ' · ' + ig.length + ' já na base' : '') + ' · ' + quando(new Date().toISOString()), !!er);
      estado.gravando = false; $('lendo').textContent = '';
      if (window.Conciliar) Conciliar.invalidar();
      desenhar();
      await Promise.all([painel(), historico()]);
    }
  }

  /* ---------- telas ---------- */
  function selo(b) {
    if (!b) return '';
    if (b.situacao === 'gravado') return `<span class="selo ok" title="${inteiro(b.novos)} novos · ${inteiro(b.saidos)} saíram">Gravado · ${inteiro(b.novos)}</span>`;
    if (b.situacao === 'igual') return '<span class="selo ig">Já na base</span>';
    return `<span class="selo er" title="${esc(b.obs)}">${esc(b.situacao === 'erro' ? 'Erro' : b.obs || 'Não gravado')}</span>`;
  }

  function desenhar() {
    const A = estado.arquivos;
    const pendentes = A.filter(a => a.res.tipo !== 'desconhecido' && !(a.base && (a.base.situacao === 'gravado' || a.base.situacao === 'igual')));
    $('btDescartar').disabled = !A.length || estado.gravando;
    $('btGravar').disabled = !pendentes.length || estado.gravando || !db.empresa;
    $('btGravar').textContent = estado.gravando ? 'Gravando' : 'Gravar';

    const tipos = {};
    for (const a of A) (tipos[a.res.nome] || (tipos[a.res.nome] = { n: 0, nr: a.res.tipo === 'desconhecido' })).n++;
    $('arquivos').innerHTML = A.length
      ? Object.keys(tipos).sort((p, q) => tipos[p].nr - tipos[q].nr || p.localeCompare(q))
          .map(t => `<div class="item${tipos[t].nr ? ' nr' : ''}"><i></i><span>${esc(t)}</span><b>${tipos[t].n}</b></div>`).join('')
      : '<div class="vazio">—</div>';

    $('conferencia').innerHTML = A.length ? A.map(a => {
      const r = a.res, nr = r.tipo === 'desconhecido';
      const saldo = r.fecha === true ? '<span class="selo ok">Fecha</span>' : r.fecha === false ? '<span class="selo nb">Não fecha</span>' : '';
      return `<div class="linha${nr ? ' nr' : ''}">
        <div class="arq" title="${esc(a.arquivo)}">${esc(a.arquivo)}</div>
        <div>${esc(r.nome)}</div>
        <div class="mono">${esc(r.conta || '')}</div>
        <div class="mono">${r.de ? dm(r.de) + ' – ' + dm(r.ate) : ''}</div>
        <div class="n">${nr ? '' : r.linhas.toLocaleString('pt-BR')}</div>
        <div class="n">${nr ? '' : brl(r.soma)}</div>
        <div>${saldo}</div>
        <div>${selo(a.base)}</div></div>`;
    }).join('') : '<div class="vazio" style="margin-top:8px">—</div>';
  }

  /* painel e mapa: o que está gravado na base (último mês com extrato) */
  async function painel() {
    if (!db.empresa) return;
    let linhas;
    try { linhas = await rpc('extratos_mes', { p_empresa: db.empresa }); } catch (e) { return; }
    const contas = {};
    let fimGeral = '';
    for (const [conta, d, valor, saldo, prov] of linhas) {
      const c = contas[conta] || (contas[conta] = { dias: {}, ultD: '', ultS: null, ant: null, fecha: true });
      const v = +valor, s = saldo == null ? null : +saldo;
      let st = 'pr';
      if (!prov) {
        const ok = c.ant === null || s === null || Math.abs(Math.round((c.ant + v) * 100) - Math.round(s * 100)) <= 0;
        st = ok ? 'ok' : 'nb';
        if (!ok) c.fecha = false;
        c.ant = s; c.ultD = d; c.ultS = s;
      }
      // o dia não fecha se uma linha não fecha; fecha se tem extrato definitivo; senão é provisório
      const cur = c.dias[d];
      c.dias[d] = st === 'nb' || cur === 'nb' ? 'nb' : st === 'ok' || cur === 'ok' ? 'ok' : 'pr';
      if (d > fimGeral) fimGeral = d;
    }
    const nomes = Object.keys(contas).sort((a, b) => (db.contas[a] || a).localeCompare(db.contas[b] || b));
    const comSaldo = nomes.filter(n => contas[n].ultS !== null);
    $('kCaixa').textContent = comSaldo.length ? mi(comSaldo.reduce((s, n) => s + contas[n].ultS, 0)) : '—';
    $('kSaldo').textContent = nomes.length ? nomes.filter(n => contas[n].fecha).length + ' / ' + nomes.length : '—';
    $('kUltimo').textContent = dma(comSaldo.length ? comSaldo.map(n => contas[n].ultD).sort()[0] : '');
    $('periodo').textContent = 'PERÍODO · ' + (fimGeral ? fimGeral.slice(5, 7) + '/' + fimGeral.slice(0, 4) : '—');
    // o que cada importação cobre (do 1º ao último dia com lançamento) e a Cielo, para o mapa
    let fb = null;
    if (fimGeral) {
      const m = fimGeral.slice(0, 7), fimMes = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
      try { fb = await rpc('faltas_base', { p_empresa: db.empresa, p_de: m + '-01', p_ate: fimMes }); } catch (e) { fb = null; }
    }
    mapa(nomes, contas, fimGeral, fb);
    if (window.Faltas) { const h = Faltas.hojeISO(); Faltas.mostrar($('pFalta'), h.slice(0, 8) + '01', h, $('pFaltaRes')); }
    if (window.PainelCurva) PainelCurva.desenhar();
  }

  function mapa(nomes, contas, fim, fb) {
    const mes = fim ? fim.slice(0, 7) : '';
    const nd = mes ? new Date(+mes.slice(0, 4), +mes.slice(5, 7), 0).getDate() : 31;
    const dia = d => mes + '-' + String(d).padStart(2, '0');
    // dia útil dentro do período de um extrato importado e sem lançamento = extrato sem movimento no dia (não falta)
    const fer = new Set(((fb && fb.feriados) || []).map(f => (Array.isArray(f) ? f[0] : f)));
    const util = iso => { const w = new Date(iso + 'T12:00:00Z').getUTCDay(); return w !== 0 && w !== 6 && !fer.has(iso); };
    const cobre = (lst, iso) => lst.some(([d0, d1]) => iso >= d0 && iso <= d1);
    const ext = {};
    for (const [c, d0, d1] of (fb && fb.extratos) || []) (ext[c] = ext[c] || []).push([d0, d1]);
    const cielo = ((fb && fb.relatorios) || []).filter(r => r[0] === 'Cielo' && r[2] && r[3]).map(r => [r[2], r[3]]);
    let h = '<tr><th></th>';
    for (let d = 1; d <= nd; d++) h += '<th>' + String(d).padStart(2, '0') + '</th>';
    h += '</tr>';
    const linhas = nomes.length ? nomes : ['', '', '', '', '', ''];
    for (const n of linhas) {
      h += '<tr><td class="c" title="' + esc(n) + '">' + esc(n ? db.contas[n] || n : 'Conta') + '</td>';
      for (let d = 1; d <= nd; d++) {
        let s = n ? contas[n].dias[dia(d)] : '';
        if (n && !s && util(dia(d)) && cobre(ext[n] || [], dia(d))) s = 'sm';
        h += '<td class="d' + (s ? ' ' + s : '') + '"></td>';
      }
      h += '</tr>';
    }
    if (mes && fb) {
      h += '<tr class="sep"><td colspan="' + (nd + 1) + '"></td></tr><tr class="cielo"><td class="c" title="Relatório de recebíveis da Cielo">Cielo</td>';
      for (let d = 1; d <= nd; d++) h += '<td class="d' + (util(dia(d)) && cobre(cielo, dia(d)) ? ' ok' : '') + '"></td>';
      h += '</tr>';
    }
    $('mapa').innerHTML = h;
  }

  async function historico() {
    if (!db.empresa) return;
    const { data, error } = await sb.from('importacoes')
      .select('id,arquivo,tipo,conta,de,ate,novos,saidos,situacao,por_email,em,fechada_em')
      .eq('empresa_id', db.empresa).in('situacao', ['gravada', 'desfeita']).order('id', { ascending: false }).limit(40);
    if (error) return;
    const ultima = (data || []).filter(x => x.situacao === 'gravada').sort((a, b) => (a.fechada_em < b.fechada_em ? 1 : -1))[0];
    $('historico').innerHTML = data && data.length ? data.map(x => `
      <div class="linha hist${x.situacao === 'desfeita' ? ' desfeita' : ''}">
        <div class="mono">${quando(x.fechada_em || x.em)}</div>
        <div class="arq" title="${esc(x.arquivo)}">${esc(x.arquivo)}</div>
        <div>${esc(x.tipo)}</div>
        <div class="mono">${esc(x.conta ? db.contas[x.conta] || x.conta : '')}</div>
        <div class="mono">${x.de ? dm(x.de) + ' – ' + dm(x.ate) : ''}</div>
        <div class="n">${inteiro(x.novos)}</div>
        <div class="n">${inteiro(x.saidos)}</div>
        <div title="${esc(x.por_email)}">${esc(x.por_email)}</div>
        <div>${x.situacao === 'desfeita' ? '<span class="selo ig">Desfeita</span>'
          : ultima && x.id === ultima.id ? `<button class="btn" data-desfazer="${x.id}">Desfazer</button>` : ''}</div>
      </div>`).join('') : '<div class="vazio" style="margin-top:8px">—</div>';
  }

  $('historico').addEventListener('click', async e => {
    const b = e.target.closest('[data-desfazer]');
    if (!b || estado.gravando) return;
    if (b.dataset.conf !== '1') { b.dataset.conf = '1'; b.textContent = 'Confirmar'; return; }
    b.disabled = true;
    try { await rpc('desfazer_importacao', { p_id: +b.dataset.desfazer }); }
    catch (err) { b.textContent = 'Erro'; b.title = err.message; return; }
    if (window.Conciliar) Conciliar.invalidar();
    await Promise.all([painel(), historico()]);
  });

  /* ---------- eventos ---------- */
  const entrada = $('entrada'), solte = $('solte');
  const abrir = () => entrada.click();
  $('btImportar').addEventListener('click', abrir);
  $('btEscolher').addEventListener('click', e => { e.stopPropagation(); abrir(); });
  solte.addEventListener('click', abrir);
  solte.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
  entrada.addEventListener('change', () => { receber(entrada.files); entrada.value = ''; });
  ['dragenter', 'dragover'].forEach(t => solte.addEventListener(t, e => { e.preventDefault(); solte.classList.add('sobre'); }));
  ['dragleave', 'drop'].forEach(t => solte.addEventListener(t, e => { e.preventDefault(); solte.classList.remove('sobre'); }));
  solte.addEventListener('drop', e => receber(e.dataTransfer.files));
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => e.preventDefault());
  $('btDescartar').addEventListener('click', () => { if (estado.gravando) return; estado.arquivos = []; estado.vistos.clear(); desenhar(); });
  $('btGravar').addEventListener('click', gravar);

  desenhar();
  mapa([], {}, '');
  entrar();
})();
