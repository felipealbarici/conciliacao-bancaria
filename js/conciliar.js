/* Tela Conciliar: lê a base ativa, roda o motor (mesma regra da v4.9) e mostra o que não casou.
   Cada decisão (casar, aceitar diferença, classificar, separar, desfazer) é gravada na base e o motor roda de novo. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = () => window.App;
  const PAG = 150;
  const st = { carregado: false, carregando: false, ent: null, R: null, lan: [], tit: [], mes: '', conta: '', busca: '', aba: 'vnc', lim: PAG, aberto: '', linhas: [], centros: [], motivos: [] };

  // o mês e a conta escolhidos ficam guardados neste navegador: atualizar a página não volta para outro mês
  const chaveEsc = () => 'conc:escolha:' + (A().db.empresa || '');
  const lerEsc = () => { try { return JSON.parse(localStorage.getItem(chaveEsc()) || '{}'); } catch (e) { return {}; } };
  const gravarEsc = () => { try { localStorage.setItem(chaveEsc(), JSON.stringify({ mes: st.mes, conta: st.conta })); } catch (e) { /* sem espaço */ } };
  const fimDoMes = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
  let faltaAberta = false;
  function faltas() {
    if (!window.Faltas || !st.mes) return;
    $('cFaltaRes').textContent = 'lendo';
    Faltas.mostrar($('cFalta'), st.mes + '-01', fimDoMes(st.mes), $('cFaltaRes'));
  }

  const ABAS = [
    ['vnc', 'Valor não confere'], ['bst', 'Banco sem título'], ['tsb', 'Título sem banco'],
    ['con', 'Conciliados'], ['cla', 'Classificados'], ['mao', 'À mão']
  ];

  const ddmm = s => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '');
  const valor = v => '<span class="' + (v < 0 ? 'neg' : 'pos') + '">' + (v < 0 ? '−' : '') + A().brl(Math.abs(v)) + '</span>';
  const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const nomeMes = m => NOMES_MES[+m.slice(5, 7) - 1] + '/' + m.slice(2, 4);
  const serialDia = iso => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000);

  /* ---------- base ---------- */
  function carregar() {
    if (st.promessa) return st.promessa;
    st.promessa = carregar0().finally(() => { st.promessa = null; });
    return st.promessa;
  }
  async function carregar0() {
    st.carregando = true; $('cLendo').textContent = 'Lendo a base';
    try {
      const { sb, db, rpc } = A();
      // a cópia do navegador vale enquanto a base for a mesma (conc_versao); decisões e cadastro vêm sempre da base
      const chaveC = 'base:' + db.empresa;
      const [cad, decRows, ver, copia] = await Promise.all([
        sb.from('cadastro').select('plano').eq('empresa_id', db.empresa).maybeSingle(),
        rpc('conc_decisoes', { p_empresa: db.empresa }),
        rpc('conc_versao', { p_empresa: db.empresa }).catch(() => null),
        window.Copia ? Copia.ler(chaveC) : null
      ]);
      if (cad.error || !cad.data) throw new Error('Cadastro da empresa não encontrado');
      const versao = ver && ver.versao;
      const valeCopia = !!(versao && copia && copia.versao === versao);
      let lanRows, titRows;
      if (valeCopia) { lanRows = copia.lanRows; titRows = copia.titRows; }
      else {
        const pLan = rpc('conc_lancamentos', { p_empresa: db.empresa });
        titRows = [];
        for (let depois = 0; ;) {
          const pag = await rpc('conc_titulos', { p_empresa: db.empresa, p_depois: depois });
          titRows.push(...pag);
          $('cLendo').textContent = 'Lendo a base · ' + titRows.length.toLocaleString('pt-BR') + ' títulos';
          if (pag.length < 15000) break;
          depois = pag[pag.length - 1][0];
        }
        lanRows = await pLan;
      }
      const plano = cad.data.plano;
      st.ent = Entrada.montar(lanRows, titRows, db.contas, plano, decRows);
      // o resultado do motor também fica na cópia, valendo para a mesma base, decisões, cadastro e motor
      const chaveR = window.Copia && versao ? [versao, Copia.marca(JSON.stringify(decRows)), Copia.marca(JSON.stringify(plano)), Copia.marca(Motor.conciliar.toString())].join('|') : '';
      st.Rpronto = valeCopia && chaveR && copia.chaveR === chaveR ? copia.R : null;
      if (window.Copia && versao) {
        const R = st.Rpronto || Motor.conciliar(st.ent);
        st.Rpronto = R;
        if (!valeCopia || copia.chaveR !== chaveR) Copia.gravar(chaveC, { versao, lanRows, titRows, chaveR, R });
      }
      st.motivos = plano.motivos || ['Outro'];
      st.linhas = (plano.linhas || []).filter(l => l[2] !== 'A conciliar').sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'pt-BR', { numeric: true })).map(l => l[1]);
      const cs = new Set((plano.contas || []).map(c => c[2]).filter(Boolean));
      for (const r of plano.regras || []) if (r[4]) cs.add(r[4]);
      cs.add('Matriz (CD e administrativo)');
      st.centros = [...cs].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const sel = $('cConta');
      sel.innerHTML = '<option value="">Todas</option>' + Object.values(db.contas).sort((a, b) => a.localeCompare(b, 'pt-BR'))
        .map(n => '<option>' + A().esc(n) + '</option>').join('');
      if (!st.conta) st.conta = lerEsc().conta || '';
      sel.value = st.conta;
      if (sel.value !== st.conta) st.conta = '';   // conta guardada que não existe mais
      st.carregado = true;
      rodar(true);
    } catch (e) {
      $('cLista').innerHTML = '<div class="vazio" style="margin-top:8px">' + A().esc(e.message) + '</div>';
    } finally { st.carregando = false; $('cLendo').textContent = ''; }
  }

  function rodar(novoMes) {
    st.R = st.Rpronto || Motor.conciliar(st.ent);
    st.Rpronto = null;
    const E = st.ent, R = st.R;
    st.lan = E.lan.map((l, i) => Object.assign({}, l, R.lan[i], { dec: E.decisoes.get(l.id) || null, dia: serialDia(l.d) }));
    st.tit = E.tit.map((t, i) => Object.assign({}, t, R.tit[i], { tsit: R.tit[i].sit, dia0: t.d, dia: serialDia(R.tit[i].dia), dv: R.tit[i].dia }));
    if (novoMes) {
      const meses = [...new Set(st.lan.map(l => l.d.slice(0, 7)))].sort();
      const hoje = new Date().toISOString().slice(0, 7);
      const ult = meses[meses.length - 1] || '';
      // fica no mês que já estava na tela; senão o último escolhido; senão o mês de hoje; senão o último com extrato
      const guardado = lerEsc().mes;
      st.mes = meses.includes(st.mes) ? st.mes : meses.includes(guardado) ? guardado : meses.includes(hoje) ? hoje : ult;
      $('cMes').innerHTML = meses.slice().reverse().map(m => '<option value="' + m + '">' + nomeMes(m) + '</option>').join('');
      $('cMes').value = st.mes;
      faltas();
    }
    desenhar();
  }

  /* ---------- filtros ---------- */
  const noFiltroL = l => l.d.slice(0, 7) === st.mes && (!st.conta || l.conta === st.conta);
  const noFiltroT = t => t.dv.slice(0, 7) === st.mes;
  function busca(txt) {
    if (!st.busca) return true;
    return txt.toUpperCase().includes(st.busca.toUpperCase());
  }
  function daAba(aba) {
    if (aba === 'tsb') return st.tit.filter(t => t.tsit === 'Título sem banco' && noFiltroT(t));
    const f = {
      vnc: l => l.sit.slice(0, 17) === 'Valor não confere',
      bst: l => l.sit === 'Banco sem título',
      con: l => l.grp === 'Conciliado com título' && !l.dec,
      cla: l => l.grp === 'Classificado sem título' && !l.dec,
      mao: l => !!l.dec
    }[aba];
    return st.lan.filter(l => noFiltroL(l) && f(l));
  }

  /* ---------- tela ---------- */
  function desenhar() {
    if (!st.carregado) return;
    const L = st.lan.filter(noFiltroL);
    const k = [L.filter(l => l.grp === 'Conciliado com título'), L.filter(l => l.grp === 'Classificado sem título'), L.filter(l => l.grp === 'Pendente')];
    k.forEach((arr, i) => {
      let e = 0, sd = 0, ec = 0;
      for (const l of arr) { if (l.flx === 'Movimento entre contas') ec += Math.abs(l.v); else if (l.v > 0) e += l.v; else sd -= l.v; }
      $('cK' + (i + 1)).textContent = A().inteiro(arr.length);
      $('cQ' + (i + 1)).innerHTML = '<span>Entradas ' + A().mi(e) + '</span><span>Saídas ' + A().mi(sd) + '</span>' + (ec ? '<span>Entre contas ' + A().mi(ec) + '</span>' : '');
    });
    const T = st.tit.filter(t => t.tsit === 'Título sem banco' && noFiltroT(t));
    $('cK4').textContent = A().inteiro(T.length); $('cQ4').textContent = A().mi(T.reduce((s, t) => s + t.v, 0));

    $('cAbas').innerHTML = ABAS.map(([id, nome]) => '<button class="aba' + (id === st.aba ? ' atual' : '') + '" data-aba="' + id + '">' + nome +
      '<b>' + A().inteiro(daAba(id).length) + '</b></button>').join('');

    const ehTit = st.aba === 'tsb';
    $('cColunas').className = 'colunas conc' + (ehTit ? ' tit' : '');
    $('cColunas').innerHTML = ehTit
      ? '<span>Dia</span><span>Tipo</span><span>Título</span><span class="n">Valor</span><span>Cobrança</span><span>Linha do caixa</span>'
      : '<span>Dia</span><span>Conta</span><span>Histórico</span><span class="n">Valor</span><span>Com o quê</span><span>Linha do caixa</span>';

    let itens = daAba(st.aba);
    if (st.busca) itens = itens.filter(x => busca(ehTit ? [x.doc, x.nome, x.hist, x.tipo, A().brl(x.v)].join(' ') : [x.h, x.doc, x.nota, x.conta, A().brl(Math.abs(x.v))].join(' ')));
    itens.sort((a, b) => (a.dia - b.dia) || (ehTit ? b.v - a.v : Math.abs(b.v) - Math.abs(a.v)));
    const mostra = itens.slice(0, st.lim);
    $('cMais').hidden = itens.length <= st.lim;
    $('cLista').innerHTML = mostra.length ? mostra.map(x => ehTit ? linhaTit(x) : linhaLan(x)).join('') : '<div class="vazio" style="margin-top:8px">—</div>';
  }

  function linhaLan(l) {
    const esc = A().esc, ab = st.aberto === 'L' + l.id;
    const com = l.dec ? 'À mão · ' + l.dec.dec + (l.dec.obs ? ' · ' + l.dec.obs : '') : l.nota || l.sit;
    return '<div class="linha conc' + (ab ? ' aberta' : '') + '" data-l="' + esc(l.id) + '">' +
      '<div class="mono">' + ddmm(l.d) + '</div><div>' + esc(l.conta) + '</div><div title="' + esc(l.h) + '">' + esc(l.h) + '</div>' +
      '<div class="n">' + valor(l.v) + '</div><div class="nota" title="' + esc(com) + '">' + esc(com) + '</div><div>' + esc(l.lin === 'A conciliar' ? '' : l.lin) + '</div></div>' +
      (ab ? detalheLan(l) : '');
  }

  function linhaTit(t) {
    const esc = A().esc, ab = st.aberto === 'T' + t.id;
    return '<div class="linha conc tit' + (ab ? ' aberta' : '') + '" data-t="' + esc(t.id) + '">' +
      '<div class="mono">' + ddmm(t.dv) + '</div><div>' + esc(t.tipo) + '</div><div title="' + esc(t.doc + ' · ' + t.nome) + '">' + esc(t.doc + ' · ' + t.nome) + '</div>' +
      '<div class="n">' + valor(t.mov === 'Saída' ? -t.v : t.v) + '</div><div class="mono">' + esc(t.cob) + '</div><div>' + esc(t.lin) + '</div></div>' +
      (ab ? detalheTit(t) : '');
  }

  const campoMotivo = obrig => '<div class="acao"><label class="campo sel' + (obrig ? ' obrig' : '') + '">Motivo<select data-campo="mot"><option value=""></option>' + opcoes(st.motivos, '') + '</select></label>' +
    '<label class="campo obs">Observação<input data-campo="obs" type="text" maxlength="300"></label></div>';
  const opcoes = (lista, atual) => lista.map(n => '<option' + (n === atual ? ' selected' : '') + '>' + A().esc(n) + '</option>').join('');
  const campoClassificar = l => '<div class="acao"><label class="campo sel">Linha do caixa<select data-campo="lin">' + opcoes(st.linhas, l.lin) + '</select></label>' +
    '<label class="campo sel">Centro<select data-campo="cen">' + opcoes(st.centros, l.cen) + '</select></label>' +
    '<button class="btn principal" data-faz="classificar">Classificar</button></div>';

  function detalheLan(l) {
    const esc = A().esc;
    let h = '<div class="detalhe" data-l="' + esc(l.id) + '">';
    h += '<div class="info"><span>' + esc(l.sit) + '</span>' + (l.nota ? '<span>' + esc(l.nota) + '</span>' : '') +
      (l.dif ? '<span>Diferença ' + valor(l.dif) + '</span>' : '') +
      (l.dec ? '<span>' + esc(l.dec.por) + ' · ' + esc(A().quando(l.dec.em) || l.dec.em) + '</span>' + (l.dec.obs ? '<span>' + esc(l.dec.obs) + '</span>' : '') : '') + '</div>';
    if (l.dec) {
      h += '<div class="acao"><button class="btn" data-faz="desfazer">Desfazer</button></div>';
    } else if (l.sit.slice(0, 17) === 'Valor não confere') {
      h += campoMotivo(true) + '<div class="acao"><button class="btn principal" data-faz="aceitar">Aceitar diferença</button><button class="btn" data-faz="separar">Separar</button></div>';
    } else if (l.sit === 'Banco sem título') {
      h += campoMotivo(false) + campoClassificar(l);
      const cand = [];
      for (const t of st.tit) { if (t.tsit !== 'Título sem banco') continue; const s = serve(l, t); if (s) cand.push(Object.assign({ t }, s)); }
      cand.sort((a, b) => a.d - b.d || a.dd - b.dd); cand.length = Math.min(cand.length, 6);
      if (cand.length) h += '<div class="cand"><div class="sub">Títulos sem banco</div>' + cand.map(({ t, d }) =>
        '<div class="opc"><span class="mono">' + ddmm(t.dv) + '</span><span>' + esc(t.tipo) + '</span><span title="' + esc(t.nome) + '">' + esc(t.doc + ' · ' + t.nome) + '</span>' +
        '<span class="n">' + A().brl(t.v) + '</span><span class="n">' + (d > 0.004 ? 'dif ' + A().brl(d) : '') + '</span>' +
        '<button class="btn" data-faz="casar" data-tid="' + esc(t.id) + '" data-dif="' + d.toFixed(2) + '">Casar</button></div>').join('') + '</div>';
    } else if (l.tid && !l.par) {
      h += '<div class="acao"><button class="btn" data-faz="separar">Separar</button></div>';
    } else if (l.grp === 'Classificado sem título') {
      h += campoMotivo(false) + campoClassificar(l);
    }
    return h + '</div>';
  }

  function detalheTit(t) {
    const esc = A().esc;
    let h = '<div class="detalhe" data-t="' + esc(t.id) + '"><div class="info"><span>' + esc(t.hist) + '</span><span>' + esc(t.plano) + '</span>' +
      (t.dia0 !== t.dv ? '<span>Vencimento ' + ddmm(t.dia0) + '</span>' : '') + '</div>';
    const cand = [];
    for (const l of st.lan) { if (l.sit !== 'Banco sem título' || l.dec) continue; const s = serve(l, t); if (s) cand.push(Object.assign({ l }, s)); }
    cand.sort((a, b) => a.d - b.d || a.dd - b.dd); cand.length = Math.min(cand.length, 6);
    if (cand.length) h += campoMotivo(false) + '<div class="cand"><div class="sub">Banco sem título</div>' + cand.map(({ l, d }) =>
      '<div class="opc"><span class="mono">' + ddmm(l.d) + '</span><span>' + esc(l.conta) + '</span><span title="' + esc(l.h) + '">' + esc(l.h) + '</span>' +
      '<span class="n">' + A().brl(Math.abs(l.v)) + '</span><span class="n">' + (d > 0.004 ? 'dif ' + A().brl(d) : '') + '</span>' +
      '<button class="btn" data-faz="casar-l" data-lid="' + esc(l.id) + '" data-dif="' + d.toFixed(2) + '">Casar</button></div>').join('') + '</div>';
    return h + '</div>';
  }

  /* sugestão = o que a regra aceitaria fora do mesmo dia: mesmo movimento, cartão só com cartão, até 5 dias, e
     valor igual ao centavo ou, dentro da tolerância, com o nome do título no histórico do banco */
  function serve(l, t) {
    // janela de sugestão = Plano e regras W12 da v4.9 ("dias para sugerir um título pago fora do dia"; só sugere)
    const dias = st.ent.plano && st.ent.plano.tol && st.ent.plano.tol.dias != null ? +st.ent.plano.tol.dias : 7;
    if ((t.mov === 'Entrada') !== (l.v > 0) || Math.abs(t.dia - l.dia) > dias || !Motor.meioConfere(l.h, l.v, t.tipo)) return null;
    const dif = Math.abs(Math.abs(l.v) - t.v);
    if (dif < 0.005) return { d: 0, dd: Math.abs(t.dia - l.dia) };
    const tol = (st.ent.plano && st.ent.plano.tol) || {};
    const lim = Math.max(+tol.min || 0, (+tol.pct || 0) * Math.abs(l.v));
    return dif <= lim && Motor.confereNome(l.h, t.nome) ? { d: dif, dd: Math.abs(t.dia - l.dia) } : null;
  }

  /* ---------- decisões ---------- */
  async function decidir(chave, d) {
    const { rpc, db } = A();
    $('cLendo').textContent = 'Gravando';
    try {
      if (d === null) { await rpc('desfazer_decisao', { p_empresa: db.empresa, p_chave: chave }); st.ent.decisoes.delete(chave); }
      else {
        await rpc('decidir', { p_empresa: db.empresa, p: { chave_lan: chave, dec: d.dec, tid: d.tid || '', linha: d.lmao || '', centro: d.cmao || '', obs: d.obs || '' } });
        st.ent.decisoes.set(chave, Object.assign({ obs: '', por: $('usuario').textContent, em: new Date().toISOString() }, d));
      }
      st.aberto = '';
      rodar(false);
    } catch (e) { $('cLendo').textContent = ''; A().aviso('Não gravado', e.message, true); return; }
    $('cLendo').textContent = '';
    const l = st.lan.find(x => x.id === chave);
    const qual = l ? A().dm(l.d) + ' · ' + l.conta + ' · ' + String(l.h || '').slice(0, 48) + ' · R$ ' + A().brl(Math.abs(l.v)) : chave;
    const oque = d === null ? 'decisão desfeita' : d.dec + (d.lmao ? ': ' + d.lmao : '') + (d.tid ? ' (com título)' : '');
    A().aviso((d === null ? 'Desfeito' : 'Gravado') + ' · ' + A().quando(new Date().toISOString()), qual + ' → ' + oque);
  }

  $('cLista').addEventListener('click', e => {
    const b = e.target.closest('[data-faz]');
    if (b) {
      const det = b.closest('.detalhe'), f = b.dataset.faz;
      const mot = det.querySelector('[data-campo=mot]'), ob = det.querySelector('[data-campo=obs]');
      const motivo = mot ? mot.value : '', texto = ob ? ob.value.trim() : '';
      const obs = (motivo ? 'Motivo: ' + motivo : '') + (texto ? (motivo ? ' | ' : '') + texto : '');
      // diferença de valor só grava com motivo (como na planilha)
      const exige = f === 'aceitar' || ((f === 'casar' || f === 'casar-l') && +b.dataset.dif > 0.004);
      if (exige && !motivo) { mot.closest('.campo').classList.add('falta'); mot.focus(); return; }
      if (f === 'casar-l') return decidir(b.dataset.lid, { dec: 'Casado à mão', tid: det.dataset.t, obs });
      const l = st.lan.find(x => x.id === det.dataset.l); if (!l) return;
      if (f === 'desfazer') return decidir(l.id, null);
      if (f === 'aceitar') return decidir(l.id, { dec: 'Diferença aceita', tid: l.tid, obs });
      if (f === 'separar') return decidir(l.id, { dec: 'Separado de: ' + l.tid, tid: l.tid, obs });
      if (f === 'casar') return decidir(l.id, { dec: 'Casado à mão', tid: b.dataset.tid, obs });
      if (f === 'classificar') return decidir(l.id, { dec: 'Classificado à mão', lmao: det.querySelector('[data-campo=lin]').value, cmao: det.querySelector('[data-campo=cen]').value, obs });
      return;
    }
    if (e.target.closest('.detalhe')) { const c = e.target.closest('.campo.falta'); if (c) c.classList.remove('falta'); return; }
    const r = e.target.closest('.linha.conc'); if (!r) return;
    const k = r.dataset.l ? 'L' + r.dataset.l : 'T' + r.dataset.t;
    st.aberto = st.aberto === k ? '' : k; desenhar();
  });
  $('cAbas').addEventListener('click', e => { const b = e.target.closest('[data-aba]'); if (!b) return; st.aba = b.dataset.aba; st.lim = PAG; st.aberto = ''; desenhar(); });
  $('cMes').addEventListener('change', () => { st.mes = $('cMes').value; st.lim = PAG; st.aberto = ''; gravarEsc(); faltas(); desenhar(); });
  $('cConta').addEventListener('change', () => { st.conta = $('cConta').value; st.lim = PAG; st.aberto = ''; gravarEsc(); desenhar(); });
  $('cFaltaVer').addEventListener('click', () => { faltaAberta = !faltaAberta; $('cFalta').hidden = !faltaAberta; $('cFaltaVer').textContent = faltaAberta ? 'Esconder' : 'Ver'; });
  let tb = 0;
  $('cBusca').addEventListener('input', () => { clearTimeout(tb); tb = setTimeout(() => { st.busca = $('cBusca').value.trim(); st.lim = PAG; desenhar(); }, 200); });
  $('cMais').addEventListener('click', () => { st.lim += PAG; desenhar(); });
  $('cAtualizar').addEventListener('click', () => { st.carregado = false; carregar(); });

  window.Conciliar = {
    abrir() { $('cOlho').textContent = $('olho').textContent; if (!st.carregado) carregar(); else desenhar(); },
    invalidar() { st.carregado = false; if (!$('vConciliar').hidden) carregar(); if (window.Fluxo && Fluxo.tela) Fluxo.tela.invalidar(); },
    // a mesma base e o mesmo resultado do motor que a tela Conciliar usa (Fluxo de caixa lê daqui)
    async dados() { if (!st.carregado) await carregar(); if (!st.carregado) throw new Error('Não consegui ler a base'); return { ent: st.ent, R: st.R }; }
  };
})();
