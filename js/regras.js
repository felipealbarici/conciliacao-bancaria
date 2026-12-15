/* Tela Regras e cadastros: a aba Plano e regras da v4.9 na web. Edita uma cópia do cadastro, mostra antes de gravar
   o que a mudança faz na conciliação (roda o motor com o cadastro novo sobre a mesma base) e grava com histórico
   (salvar_cadastro só grava se ninguém mudou o cadastro depois que a tela o leu). */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = () => window.App;
  const esc = s => A().esc(s);
  const copia = o => JSON.parse(JSON.stringify(o));
  const VALE = ['Entrada e saída', 'Entrada', 'Saída'];
  // linhas que o motor acha pela ordem (cartão, boleto, PIX, dinheiro, padrão de entrada e de saída): ordem e nome travados
  const SISTEMA = ['1.01', '1.02', '1.03', '1.04', '1.07', '1.11'];
  const st = { orig: null, ed: null, versao: null, por: '', aba: 'regras', ent: null, R: null, teste: -1, efeito: null, tEf: 0, carregando: false };

  /* ---------- o que cada aba edita ---------- */
  const linhasNomes = () => st.ed.linhas.slice().sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'pt', { numeric: true })).map(l => l[1]);
  const centrosNomes = () => (st.ed.centros || []).map(c => c[1]);
  const contasNomes = () => (st.ed.contas || []).map(c => c[1]);
  const fluxosNomes = () => [...new Set(st.ed.linhas.map(l => l[2]))];
  const ABAS = {
    regras: { rot: 'Regras', chave: 'regras', ajuda: 'A primeira regra que bater vale. O texto é procurado no histórico do extrato (sem diferença de maiúscula; aceita | para "ou" e parênteses). "Sozinho = Sim" classifica sem título; "Não" só sugere.',
      cols: [['Texto procurado no histórico', 'txt', 'larga'], ['Vale para', VALE], ['Só nesta conta (vazio = todas)', () => [''].concat(contasNomes())], ['Linha do caixa', linhasNomes], ['Centro (vazio = o da conta)', () => [''].concat(centrosNomes())], ['Sozinho?', ['Sim', 'Não']], ['Para que serve', 'txt', 'larga']],
      novo: () => ['', 'Entrada e saída', '', 'A conciliar', '', 'Não', ''], ordem: true, testar: true },
    aprendido: { rot: 'Aprendido', chave: 'aprendido', ajuda: 'O que foi classificado à mão e o sistema passou a fazer sozinho. "Esquecer" apaga o aprendizado (o que já foi decidido à mão continua).',
      cols: [['Histórico (sem números)', 'ro', 'larga'], ['Movimento', 'ro'], ['Conta', 'ro'], ['Linha do caixa', linhasNomes], ['Centro', () => [''].concat(centrosNomes())], ['Aprendido em', 'ro'], ['Por', 'ro']], apagar: 'Esquecer' },
    linhas: { rot: 'Linhas do caixa', chave: 'linhas', ajuda: 'Estrutura do caixa (método direto). O nome de uma linha em uso não muda nem sai: crie outra e troque as regras para ela.',
      cols: [['Ordem', 'txt', 'curta'], ['Linha do caixa', 'nome', 'larga'], ['Fluxo', fluxosNomes]], novo: () => ['', '', 'Operacional (FCO)'], usado: 1 },
    centros: { rot: 'Centros', chave: 'centros', ajuda: 'Centros de custo. O nome de um centro em uso não muda nem sai.',
      cols: [['Código', 'txt', 'curta'], ['Centro', 'nome', 'larga'], ['Tipo', ['Matriz', 'Loja', 'Canal', 'CD', 'Administrativo']]], novo: () => ['', '', 'Administrativo'], usado: 1 },
    contas: { rot: 'Contas bancárias', chave: 'contas', ajuda: 'Contas que entram na conciliação. Número e nome vêm do cadastro de contas da importação; aqui muda o centro.',
      cols: [['Nº da conta', 'ro', 'curta'], ['Nome', 'ro'], ['Centro', centrosNomes]] },
    depara: { rot: 'De-para do Jacsys', chave: 'depara', ajuda: 'Plano de contas do Jacsys → linha do caixa (vale o prefixo mais comprido). Em recebimento de cliente, a forma de cobrança decide cartão, PIX ou dinheiro.',
      cols: [['Prefixo Jacsys', 'txt', 'curta'], ['Linha do caixa', linhasNomes], ['O que é', 'txt', 'larga']], novo: () => ['', 'Outras saídas operacionais', ''] },
    feriados: { rot: 'Feriados', chave: 'feriados', ajuda: 'Feriados bancários: título que vence no feriado cai no próximo dia útil.',
      cols: [['Data', 'data'], ['Feriado', 'txt', 'larga']], novo: () => ['', ''] },
    motivos: { rot: 'Motivos da diferença', chave: 'motivos', ajuda: 'Lista de motivos ao casar com valor diferente ou aceitar diferença.', cols: [['Motivo', 'txt', 'larga']], novo: () => [''], simples: true },
    gravame: { rot: 'Recebíveis retidos', chave: 'gravame', ajuda: 'Recebíveis da Cielo retidos em garantia (gravame Bradesco, conta 4228-5, fora do caixa livre): somam no cartão e saem em Garantia de recebíveis.',
      cols: [['Dia', 'data'], ['Valor retido (R$)', 'num'], ['Origem', 'txt', 'larga']], novo: () => ['', 0, ''] },
    tol: { rot: 'Tolerâncias', especial: true },
    hist: { rot: 'Histórico', especial: true }
  };
  const TOL = [['pct', 'Diferença aceita para mostrar "valor não confere" (% do valor)', 100], ['min', 'Diferença mínima em R$ para mostrar "valor não confere"', 1],
    ['lote', 'Diferença aceita para casar um lote de cartões ou boletos (R$)', 1], ['dias', 'Dias para sugerir um título pago fora do dia (só sugere, não concilia)', 1],
    ['cent', 'Diferença de centavos que concilia sozinha, com o mesmo nome (R$; 0 = desliga)', 1]];

  /* ---------- base ---------- */
  async function carregar() {
    if (st.carregando) return;
    st.carregando = true; $('rLendo').textContent = 'Lendo o cadastro';
    try {
      const [cad, d] = await Promise.all([A().rpc('ler_cadastro', { p_empresa: A().db.empresa }), Conciliar.dados()]);
      // feriados antigos vinham só com a data: passam a [data, nome]
      const norm = p => { p.feriados = (p.feriados || []).map(f => Array.isArray(f) ? f : [f, '']); p.tol = p.tol || {}; return p; };
      st.orig = norm(cad.plano); st.versao = cad.versao; st.por = cad.por || '';
      st.ent = d.ent; st.R = d.R;
      st.ed = copia(st.orig); st.teste = -1; st.efeito = null;
      desenhar();
    } catch (e) { $('rCorpo').innerHTML = '<div class="vazio">' + esc(e.message) + '</div>'; }
    finally { st.carregando = false; $('rLendo').textContent = ''; }
  }

  /* ---------- uso (o que não pode mudar de nome nem sair) ---------- */
  function usos(aba) {
    const u = new Map(), soma = (k, por) => { if (!k) return; const x = u.get(k) || []; if (!x.includes(por)) x.push(por); u.set(k, x); };
    const p = st.ed;
    if (aba === 'linhas') {
      for (const r of p.regras || []) soma(r[3], 'regra'); for (const r of p.depara || []) soma(r[1], 'de-para'); for (const r of p.aprendido || []) soma(r[3], 'aprendido');
      for (const dc of st.ent.decisoes.values()) soma(dc.lmao, 'decisão à mão');
      for (const x of st.R.lan) soma(x.lin, 'lançamento'); for (const x of st.R.tit) soma(x.lin, 'título');
      for (const l of p.linhas) if (SISTEMA.includes(st.orig.linhas.find(o => o[1] === l[1])?.[0]) || /^Garantia de receb/i.test(l[1]) || l[1] === 'A conciliar') soma(l[1], 'sistema');
    } else if (aba === 'centros') {
      for (const r of p.regras || []) soma(r[4], 'regra'); for (const r of p.contas || []) soma(r[2], 'conta'); for (const r of p.aprendido || []) soma(r[4], 'aprendido');
      for (const dc of st.ent.decisoes.values()) soma(dc.cmao, 'decisão à mão'); for (const x of st.R.lan) soma(x.cen, 'lançamento');
    }
    return u;
  }

  /* ---------- desenho ---------- */
  function desenhar() {
    if (!st.ed) return;
    $('rAbas').innerHTML = Object.entries(ABAS).map(([k, a]) => {
      const n = a.chave ? (st.ed[a.chave] || []).length : '';
      return '<button class="aba' + (k === st.aba ? ' atual' : '') + '" data-aba="' + k + '">' + a.rot + (n !== '' ? ' <i>' + n + '</i>' : '') + '</button>';
    }).join('');
    $('rVersao').textContent = st.versao ? 'cadastro de ' + new Date(st.versao).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + (st.por ? ' · ' + st.por : '') : '';
    const a = ABAS[st.aba];
    if (st.aba === 'tol') desenharTol(); else if (st.aba === 'hist') desenharHist(); else desenharTabela(a);
    barra();
  }

  function campo(tipo, v, i, j, trava) {
    const at = ' data-i="' + i + '" data-j="' + j + '"';
    if (tipo === 'ro' || trava) return '<span class="ro" title="' + esc(v) + '">' + esc(v) + '</span>';
    if (Array.isArray(tipo) || typeof tipo === 'function') {
      const ops = typeof tipo === 'function' ? tipo() : tipo;
      const lista = ops.includes(v) ? ops : [v].concat(ops);
      return '<select' + at + (ops.includes(v) ? '' : ' class="erro" title="Não está no cadastro"') + '>' + lista.map(o => '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>';
    }
    if (tipo === 'num') return '<input type="number" step="0.01"' + at + ' value="' + esc(v) + '">';
    if (tipo === 'data') return '<input type="date"' + at + ' value="' + esc(v) + '">';
    return '<input type="text"' + at + ' value="' + esc(v) + '">';
  }

  function desenharTabela(a) {
    const rows = st.ed[a.chave] || (st.ed[a.chave] = []);
    const u = a.usado ? usos(st.aba) : null;
    let h = '<p class="r-ajuda">' + esc(a.ajuda) + '</p><table class="r-tab"><thead><tr>' + (a.ordem ? '<th class="num">#</th>' : '') +
      a.cols.map(c => '<th class="' + (c[2] || '') + '">' + esc(c[0]) + '</th>').join('') + (a.testar ? '<th class="n">No banco</th>' : '') + (a.usado ? '<th>Em uso</th>' : '') + '<th></th></tr></thead><tbody>';
    const cont = a.testar ? contagemRegras() : null;
    rows.forEach((r, i) => {
      const row = a.simples ? [r] : r;
      const emUso = u && u.get(row[1]);
      h += '<tr class="' + (a.testar && st.teste === i ? 'sel' : '') + '">' + (a.ordem ? '<td class="num">' + (i + 1) + '</td>' : '');
      const sist = st.aba === 'linhas' && emUso && emUso.includes('sistema');
      a.cols.forEach((c, j) => { h += '<td class="' + (c[2] || '') + '">' + campo(c[1] === 'nome' ? 'txt' : c[1], row[j] == null ? '' : row[j], i, j, (c[1] === 'nome' && emUso) || (sist && j === 0)) + '</td>'; });
      if (a.testar) { const c = cont[i]; h += '<td class="n" title="acha ' + c.acha + ' lançamentos; decide ' + c.decide + ' (as regras de cima pegam o resto)">' + (c.erro ? '<b class="erro">texto inválido</b>' : c.decide.toLocaleString('pt-BR') + (c.acha !== c.decide ? ' <small>de ' + c.acha.toLocaleString('pt-BR') + '</small>' : '')) + '</td>'; }
      if (a.usado) h += '<td class="uso">' + (emUso ? esc(emUso.join(', ')) : '—') + '</td>';
      h += '<td class="acoes">' + (a.ordem ? '<button class="btn mini" data-f="sobe" data-i="' + i + '" title="Subir">↑</button><button class="btn mini" data-f="desce" data-i="' + i + '" title="Descer">↓</button>' : '') +
        (a.testar ? '<button class="btn mini" data-f="testar" data-i="' + i + '">' + (st.teste === i ? 'Fechar' : 'Ver') + '</button>' : '') +
        (st.aba === 'contas' || emUso ? '' : '<button class="btn mini" data-f="apagar" data-i="' + i + '">' + (a.apagar || 'Apagar') + '</button>') + '</td></tr>';
      if (a.testar && st.teste === i) h += '<tr class="teste"><td colspan="' + (a.cols.length + 4) + '">' + testeRegra(i) + '</td></tr>';
    });
    h += '</tbody></table>';
    if (a.novo) h += '<div class="rodape"><button class="btn" data-f="novo">+ ' + (st.aba === 'regras' ? 'Nova regra (entra no fim; suba com ↑)' : 'Incluir') + '</button></div>';
    if (st.aba === 'contas') h += '<p class="r-ajuda">Conta nova (por exemplo a da garantia Cielo 4228-5) entra pelo cadastro de contas da importação: me peça.</p>';
    $('rCorpo').innerHTML = h;
  }

  function desenharTol() {
    const t = st.ed.tol || (st.ed.tol = {}), cfg = A().db.cfg || {};
    let h = '<p class="r-ajuda">Casar é no mesmo dia e mesmo valor; diferença até o valor de centavos, com o mesmo nome, concilia sozinha e fica marcada. O resto das tolerâncias só decide o que aparece como "valor não confere" e o que é sugerido; quem confirma é você.</p><table class="r-tab"><tbody>';
    for (const [k, rot, mult] of TOL) h += '<tr><th>' + esc(rot) + '</th><td><input type="number" step="any" data-tol="' + k + '" data-mult="' + mult + '" value="' + (t[k] == null ? '' : +(t[k] * mult).toFixed(4)) + '">' + (mult === 100 ? ' %' : '') + '</td></tr>';
    h += '<tr><th>Liquidadas: cobranças ignoradas (caixa das lojas)</th><td><span class="ro">' + esc((cfg.liqIgnCob || []).join(', ')) + '</span></td></tr>' +
      '<tr><th>Liquidadas: contas do Jacsys ignoradas (marketplace)</th><td><span class="ro">' + esc((cfg.liqIgnConta || []).join(', ')) + '</span></td></tr>' +
      '<tr><th>Horizonte da projeção (dias depois da data do relatório)</th><td><span class="ro">' + esc(cfg.horiz) + '</span></td></tr></tbody></table>' +
      '<p class="r-ajuda">As três últimas valem na importação dos relatórios (ficam no cadastro de parâmetros).</p>';
    $('rCorpo').innerHTML = h;
  }

  async function desenharHist() {
    $('rCorpo').innerHTML = '<div class="vazio">Lendo</div>';
    try {
      const h = await A().rpc('historico_cadastro', { p_empresa: A().db.empresa });
      $('rCorpo').innerHTML = '<p class="r-ajuda">Cada gravação guarda como o cadastro estava antes. Cadastro atual gravado por ' + esc(st.por || '—') + '.</p>' +
        (h.length ? '<table class="r-tab"><thead><tr><th>Quando</th><th>Quem</th><th class="larga">O que mudou</th></tr></thead><tbody>' +
          h.map(x => '<tr><td>' + new Date(x[3]).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) + '</td><td>' + esc(x[2]) + '</td><td class="larga">' + esc(x[1]).replace(/ · /g, '<br>') + '</td></tr>').join('') + '</tbody></table>'
          : '<div class="vazio">Nenhuma gravação feita por esta tela ainda.</div>');
    } catch (e) { $('rCorpo').innerHTML = '<div class="vazio">' + esc(e.message) + '</div>'; }
  }

  /* ---------- regras: quanto cada uma acha no banco ---------- */
  function casaRegra(r, l) {
    const re = new RegExp(r[0], 'i'), v = +l.v;
    return (r[1] === 'Entrada e saída' || (r[1] === 'Entrada') === (v >= 0)) && (!r[2] || r[2] === l.conta) && re.test(String(l.h || '').toUpperCase());
  }
  function contagemRegras() {
    const rs = st.ed.regras, out = rs.map(() => ({ acha: 0, decide: 0, erro: false })), res = [];
    rs.forEach((r, j) => { try { res[j] = new RegExp(r[0] || '(?!)', 'i'); } catch (e) { out[j].erro = true; res[j] = null; } });
    for (const l of st.ent.lan) {
      const v = +l.v, h = String(l.h || '').toUpperCase(); let primeira = -1;
      for (let j = 0; j < rs.length; j++) {
        const r = rs[j];
        if (!res[j] || !r[0]) continue;
        if ((r[1] === 'Entrada e saída' || (r[1] === 'Entrada') === (v >= 0)) && (!r[2] || r[2] === l.conta) && res[j].test(h)) { out[j].acha++; if (primeira < 0) primeira = j; }
      }
      if (primeira >= 0) out[primeira].decide++;
    }
    return out;
  }
  function testeRegra(i) {
    const r = st.ed.regras[i];
    let re; try { re = new RegExp(r[0], 'i'); } catch (e) { return '<b class="erro">O texto não é válido: ' + esc(e.message) + '</b>'; }
    if (!r[0]) return 'Escreva o texto procurado.';
    const ach = [];
    st.ent.lan.forEach((l, k) => { if (casaRegra(r, l)) ach.push(k); });
    const antes = st.ed.regras.slice(0, i);
    const meus = ach.filter(k => !antes.some(a => { try { return a[0] && casaRegra(a, st.ent.lan[k]); } catch (e) { return false; } }));
    const pend = meus.filter(k => st.R.lan[k].grp === 'Pendente').length, comTit = meus.filter(k => st.R.lan[k].grp === 'Conciliado com título').length;
    let h = '<div class="r-teste"><b>Acha ' + ach.length.toLocaleString('pt-BR') + ' lançamento(s) no banco; esta regra decide ' + meus.length.toLocaleString('pt-BR') + '</b> (as regras de cima pegam ' + (ach.length - meus.length) + '). ' +
      'Dos que ela decide, ' + comTit + ' casam com título (a regra só vale para o que não tem título) e ' + pend + ' estão pendentes hoje.' +
      '<table class="r-tab"><thead><tr><th>Dia</th><th>Conta</th><th class="larga">Histórico</th><th class="n">Valor</th><th>Situação hoje</th><th>Linha hoje</th></tr></thead><tbody>';
    for (const k of meus.slice(0, 40)) { const l = st.ent.lan[k], x = st.R.lan[k]; h += '<tr><td>' + l.d.slice(8, 10) + '/' + l.d.slice(5, 7) + '/' + l.d.slice(2, 4) + '</td><td>' + esc(l.conta) + '</td><td class="larga">' + esc(l.h) + '</td><td class="n' + (l.v < 0 ? ' neg' : '') + '">' + A().brl(l.v) + '</td><td>' + esc(x.sit) + '</td><td>' + esc(x.lin) + '</td></tr>'; }
    if (meus.length > 40) h += '<tr><td colspan="6">… e mais ' + (meus.length - 40) + '</td></tr>';
    return h + '</tbody></table></div>';
  }

  /* ---------- o que mudou e o efeito na conciliação ---------- */
  function mudancas() {
    const o = st.orig, e = st.ed, out = [];
    const CH = { linhas: 1, centros: 1 };
    for (const [k, a] of Object.entries(ABAS)) {
      if (!a.chave) continue;
      const x = o[a.chave] || [], y = e[a.chave] || [];
      if (JSON.stringify(x) === JSON.stringify(y)) continue;
      const c = CH[k] || 0, ch = r => String(a.simples ? r : r[c]), js = r => JSON.stringify(r);
      const mx = new Map(x.map(r => [ch(r), js(r)])), my = new Map(y.map(r => [ch(r), js(r)]));
      const det = [];
      y.forEach((r, n) => { const kk = ch(r); if (!mx.has(kk)) det.push('nova "' + kk + '"' + (k === 'regras' ? ' na posição ' + (n + 1) : '')); else if (mx.get(kk) !== js(r)) det.push('mudou "' + kk + '"'); });
      for (const r of x) { const kk = ch(r); if (!my.has(kk)) det.push('tirou "' + kk + '"'); }
      if (!det.length) det.push('ordem mudada');
      else if (k === 'regras' && x.map(ch).filter(z => my.has(z)).join('|') !== y.map(ch).filter(z => mx.has(z)).join('|')) det.push('ordem mudada');
      out.push(a.rot + ': ' + det.slice(0, 8).join(', ') + (det.length > 8 ? ' e mais ' + (det.length - 8) : ''));
    }
    for (const [k, rot] of TOL) if ((o.tol || {})[k] !== (e.tol || {})[k]) out.push('Tolerância "' + rot + '": ' + (o.tol || {})[k] + ' → ' + (e.tol || {})[k]);
    return out;
  }
  function problemas() {
    const p = st.ed, out = [], lin = new Set(p.linhas.map(l => l[1])), cen = new Set(centrosNomes());
    p.regras.forEach((r, i) => {
      if (!r[0]) out.push('Regra ' + (i + 1) + ': sem texto'); else { try { new RegExp(r[0], 'i'); } catch (e) { out.push('Regra ' + (i + 1) + ': texto inválido'); } }
      if (!lin.has(r[3])) out.push('Regra ' + (i + 1) + ': linha do caixa fora do cadastro');
      if (r[4] && cen.size && !cen.has(r[4])) out.push('Regra ' + (i + 1) + ': centro fora do cadastro');
    });
    const nl = p.linhas.map(l => l[1]); if (nl.some(n => !n)) out.push('Linha do caixa sem nome'); if (new Set(nl).size !== nl.length) out.push('Linha do caixa repetida');
    if (p.linhas.some(l => !l[0])) out.push('Linha do caixa sem ordem');
    (p.depara || []).forEach((r, i) => { if (!r[0]) out.push('De-para ' + (i + 1) + ': sem prefixo'); if (!lin.has(r[1])) out.push('De-para ' + r[0] + ': linha fora do cadastro'); });
    const pf = (p.depara || []).map(r => r[0]); if (new Set(pf).size !== pf.length) out.push('De-para: prefixo repetido');
    (p.feriados || []).forEach((f, i) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(Array.isArray(f) ? f[0] : f)) out.push('Feriado ' + (i + 1) + ': sem data'); });
    (p.gravame || []).forEach((g, i) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(g[0])) out.push('Recebível retido ' + (i + 1) + ': sem data'); });
    if ((p.motivos || []).some(m => !m)) out.push('Motivo em branco');
    for (const [k] of TOL) if (!(+p.tol[k] >= 0)) out.push('Tolerância inválida');
    return out;
  }
  function efeito() {
    clearTimeout(st.tEf);
    st.tEf = setTimeout(() => {
      if (problemas().length || !mudancas().length) { st.efeito = null; barra(); return; }
      const ent2 = Object.assign({}, st.ent, { plano: st.ed });
      let R2; try { R2 = Motor.conciliar(ent2); } catch (e) { st.efeito = { erro: e.message }; barra(); return; }
      const lista = [];
      R2.lan.forEach((x, i) => { const y = st.R.lan[i]; if (x.sit !== y.sit || x.lin !== y.lin || x.cen !== y.cen) lista.push(i); });
      const tit = R2.tit.filter((x, k) => x.sit !== st.R.tit[k].sit).length;
      st.efeito = { lista, tit, R2 }; barra();
    }, 500);
  }

  function barra() {
    const m = mudancas(), p = problemas(), b = $('rBarra');
    if (!m.length) { b.hidden = true; return; }
    b.hidden = false;
    let h = '<div class="r-mud"><b>Você mudou:</b> ' + esc(m.join(' · ')) + '</div>';
    if (p.length) h += '<div class="r-prob">Antes de gravar, arrume: ' + esc(p.slice(0, 6).join(' · ')) + (p.length > 6 ? ' …' : '') + '</div>';
    else if (st.efeito && st.efeito.erro) h += '<div class="r-prob">' + esc(st.efeito.erro) + '</div>';
    else if (st.efeito) {
      const n = st.efeito.lista.length;
      h += '<div class="r-ef">Na conciliação: <b>' + n.toLocaleString('pt-BR') + ' lançamento(s) do banco mudam</b> de situação, linha ou centro' + (st.efeito.tit ? '; ' + st.efeito.tit + ' título(s) mudam de situação' : '') + '.' +
        (n ? ' <a href="#" data-f="verEf">' + (st.verEf ? 'Esconder' : 'Ver quais') + '</a>' : '') + '</div>';
      if (st.verEf && n) {
        h += '<table class="r-tab"><thead><tr><th>Dia</th><th>Conta</th><th class="larga">Histórico</th><th class="n">Valor</th><th>Hoje</th><th>Com a mudança</th></tr></thead><tbody>';
        for (const i of st.efeito.lista.slice(0, 60)) {
          const l = st.ent.lan[i], x = st.R.lan[i], y = st.efeito.R2.lan[i];
          h += '<tr><td>' + l.d.slice(8, 10) + '/' + l.d.slice(5, 7) + '</td><td>' + esc(l.conta) + '</td><td class="larga">' + esc(l.h) + '</td><td class="n">' + A().brl(l.v) + '</td><td>' + esc(x.sit + ' · ' + x.lin) + '</td><td>' + esc(y.sit + ' · ' + y.lin) + '</td></tr>';
        }
        if (n > 60) h += '<tr><td colspan="6">… e mais ' + (n - 60) + '</td></tr>';
        h += '</tbody></table>';
      }
    } else h += '<div class="r-ef">Calculando o efeito na conciliação…</div>';
    h += '<div class="r-bot"><span class="esp"></span><button class="btn" data-f="descartar">Descartar</button><button class="btn forte" data-f="gravar"' + (p.length ? ' disabled' : '') + '>Gravar</button></div>';
    b.innerHTML = h;
  }

  async function gravar() {
    const m = mudancas(); if (!m.length || problemas().length) return;
    const b = $('rBarra'); b.querySelectorAll('button').forEach(x => { x.disabled = true; });
    try {
      const r = await A().rpc('salvar_cadastro', { p_empresa: A().db.empresa, p_plano: st.ed, p_versao: st.versao, p_o_que: m.join(' · ') });
      st.versao = r.versao; st.por = r.por; st.orig = copia(st.ed); st.efeito = null; st.verEf = false;
      aviso('Gravado às ' + new Date(r.versao).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '. A conciliação foi refeita com o cadastro novo.', true);
      Conciliar.invalidar();
      const d = await Conciliar.dados(); st.ent = d.ent; st.R = d.R;
      desenhar();
    } catch (e) { aviso('Não gravado: ' + e.message, false); barra(); }
  }
  function aviso(t, ok) { const a = $('rAviso'); a.hidden = false; a.className = 'fx-msg ' + (ok ? 'ok' : 'nao'); a.textContent = (ok ? '✔ ' : '✖ ') + t; clearTimeout(aviso.t); aviso.t = setTimeout(() => { a.hidden = true; }, 12000); A().aviso(ok ? 'Feito' : 'Não feito', t, !ok); }

  /* ---------- eventos ---------- */
  function muda(el) {
    if (el.dataset.tol) { st.ed.tol[el.dataset.tol] = el.value === '' ? null : +el.value / +el.dataset.mult; desenharTol(); barra(); efeito(); return; }
    const a = ABAS[st.aba], i = +el.dataset.i, j = +el.dataset.j, rows = st.ed[a.chave];
    let v = el.value; if (el.type === 'number') v = v === '' ? 0 : +v;
    if (a.simples) rows[i] = v; else rows[i][j] = v;
    if (st.aba === 'regras' && j === 0) { desenharTabela(a); } // recontar no banco
    barra(); efeito();
  }
  $('rCorpo').addEventListener('change', e => { if (e.target.matches('input,select')) muda(e.target); });
  $('rCorpo').addEventListener('click', e => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    const a = ABAS[st.aba], rows = st.ed[a.chave], i = +b.dataset.i;
    if (b.dataset.f === 'novo') { rows.push(a.simples ? '' : a.novo()); if (a.testar) st.teste = rows.length - 1; }
    else if (b.dataset.f === 'apagar') { if (!confirm((a.apagar || 'Apagar') + ' esta linha? Só sai de verdade quando você clicar em Gravar.')) return; rows.splice(i, 1); st.teste = -1; }
    else if (b.dataset.f === 'sobe' && i > 0) { [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; if (st.teste === i) st.teste--; }
    else if (b.dataset.f === 'desce' && i < rows.length - 1) { [rows[i + 1], rows[i]] = [rows[i], rows[i + 1]]; if (st.teste === i) st.teste++; }
    else if (b.dataset.f === 'testar') st.teste = st.teste === i ? -1 : i;
    else return;
    desenhar(); efeito();
  });
  $('rBarra').addEventListener('click', e => {
    const b = e.target.closest('[data-f]'); if (!b) return; e.preventDefault();
    if (b.dataset.f === 'gravar') gravar();
    else if (b.dataset.f === 'descartar') { if (confirm('Descartar o que você mudou e voltar ao cadastro gravado?')) { st.ed = copia(st.orig); st.efeito = null; st.teste = -1; desenhar(); } }
    else if (b.dataset.f === 'verEf') { st.verEf = !st.verEf; barra(); }
  });
  $('rAbas').addEventListener('click', e => { const b = e.target.closest('[data-aba]'); if (!b) return; st.aba = b.dataset.aba; st.teste = -1; desenhar(); });
  $('rAtualizar').addEventListener('click', () => { if (mudancas().length && !confirm('Atualizar descarta o que você mudou e não gravou. Continuar?')) return; Conciliar.invalidar(); carregar(); });
  window.addEventListener('beforeunload', e => { if (st.ed && mudancas().length) { e.preventDefault(); e.returnValue = ''; } });

  window.Regras = {
    abrir() { $('rOlho').textContent = $('olho').textContent; if (!st.ed) carregar(); else desenhar(); },
    sujo: () => !!(st.ed && mudancas().length)
  };
})();
