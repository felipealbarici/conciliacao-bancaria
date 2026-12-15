/* Tela Fechamento: confere se o mês pode fechar (extrato completo, saldos batem, fluxo confere com o saldo, nenhum
   lançamento do banco pendente), fecha guardando o retrato do mês e trava o mês na base (fechar_mes); reabrir pede motivo.
   Os números saem do mesmo motor e do mesmo fluxo das telas Conciliar e Fluxo de caixa. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = () => window.App;
  const esc = s => A().esc(s);
  const st = { ent: null, R: null, fech: [], mes: '', carregando: false, cache: new Map() };
  const NOMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const nomeMes = m => NOMES[+m.slice(5, 7) - 1] + '/' + m.slice(0, 4);
  const ddmm = s => s.slice(8, 10) + '/' + s.slice(5, 7);
  const fimMes = m => { const d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)); return d.toISOString().slice(0, 10); };
  const rs = v => (v < 0 ? '−' : '') + 'R$ ' + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const quando = s => new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const vivo = m => st.fech.find(f => f.mes.slice(0, 7) === m && !f.reaberto_em);

  async function carregar() {
    if (st.carregando) return;
    st.carregando = true; $('feLendo').textContent = 'Lendo a base';
    try {
      const [d, f] = await Promise.all([Conciliar.dados(), A().rpc('listar_fechamentos', { p_empresa: A().db.empresa })]);
      st.ent = d.ent; st.R = d.R; st.fech = f; st.cache.clear();
      const meses = [...new Set(st.ent.lan.map(l => l.d.slice(0, 7)))].sort();
      if (!st.mes || !meses.includes(st.mes)) {
        const hoje = new Date().toISOString().slice(0, 7), ult = meses[meses.length - 1] || '';
        st.mes = ult === hoje && meses.length > 1 ? meses[meses.length - 2] : ult;
      }
      st.meses = meses;
      desenhar();
    } catch (e) { $('feCorpo').innerHTML = '<div class="vazio">' + esc(e.message) + '</div>'; }
    finally { st.carregando = false; $('feLendo').textContent = ''; }
  }

  /* ---------- o mês hoje: retrato e conferência ---------- */
  function retrato(m) {
    if (st.cache.has(m)) return st.cache.get(m);
    const ent = st.ent, R = st.R, plano = ent.plano || {};
    const ult = ent.lan.reduce((x, l) => l.d > x ? l.d : x, ''), fim = fimMes(m);
    const dia = fim < ult ? fim : ult;
    const O = Fluxo.montar(ent, R, dia);
    const om = O.meses.find(x => x.m === m) || { lin: {}, flx: {}, var: 0, conta: {}, total: 0, confere: 0, qtd: 0, casados: 0, classificados: 0, pendentes: 0, receber: 0, recebido: 0, pagar: 0, pago: 0 };
    const contasOrd = (plano.contas || []).map(c => c[1]);
    const S = Fluxo.saldos(ent.lan, contasOrd);
    const iM = O.meses.findIndex(x => x.m === m), ant = iM > 0 ? O.meses[iM - 1] : null;
    // saldo de cada conta: fim do mês anterior, entradas, saídas, fim do mês
    const contas = contasOrd.map(c => {
      let en = 0, sa = 0, naoBate = 0, dias = 0;
      for (const x of S.dia.values()) if (x.conta === c && Motor.isoDe(x.d).slice(0, 7) === m) { en += x.en; sa += x.sa; dias++; if (!x.bate) naoBate++; }
      const fimC = om.conta[c] || 0;
      // fim do mês anterior: o saldo do extrato (no 1º mês, a abertura do 1º dia de cada conta)
      const ini = ant ? (ant.conta[c] || 0) : (S.serie.conta[c] ? S.serie.conta[c][0] : 0);
      return { conta: c, ini, en, sa, fim: fimC, dias, naoBate };
    });
    // extrato faltando (dia útil sem extrato no meio de dias com extrato) no mês
    const faltas = [];
    for (const [c, ds] of Object.entries(R.gaps || {})) for (const [d, o] of Object.entries(ds)) if (d.slice(0, 7) === m) faltas.push({ conta: c, d, o });
    const pend = [], tsb = [];
    ent.lan.forEach((l, i) => { if (l.d.slice(0, 7) === m && R.lan[i].grp === 'Pendente') pend.push({ d: l.d, conta: l.conta, h: l.h, v: l.v, sit: R.lan[i].sit }); });
    ent.tit.forEach((t, k) => { const r = R.tit[k]; if (r.sit === 'Título sem banco' && r.dia.slice(0, 7) === m) tsb.push({ tipo: t.tipo, doc: t.doc, nome: t.nome, venc: t.d, dia: r.dia, v: t.mov === 'Saída' ? -t.v : +t.v }); });
    const naoBate = contas.reduce((s, c) => s + c.naoBate, 0);
    const chk = [
      { id: 'extrato', ok: ult >= fim && !faltas.length, trava: true, txt: ult < fim ? 'Extrato só até ' + ddmm(ult) + ': falta importar até ' + ddmm(fim) + '.' : faltas.length ? faltas.length + ' dia(s)-conta sem extrato ou com extrato incompleto.' : 'Extrato de todas as contas até ' + ddmm(fim) + ', sem dia faltando.' },
      { id: 'saldos', ok: naoBate === 0, trava: true, txt: naoBate ? naoBate + ' dia(s)-conta em que o saldo não bate com o extrato.' : 'O saldo de todas as contas bate com o extrato em todos os dias.' },
      { id: 'fluxo', ok: Math.abs(om.confere) < 0.005, trava: true, txt: Math.abs(om.confere) < 0.005 ? 'Variação do caixa no fluxo = variação dos saldos dos bancos (' + rs(om.var) + ').' : 'Fluxo e saldo dos bancos diferem em ' + rs(om.confere) + '.' },
      { id: 'pend', ok: pend.length === 0, trava: true, txt: pend.length ? pend.length + ' lançamento(s) do banco sem título ou com valor que não confere (' + rs(pend.reduce((s, p) => s + p.v, 0)) + ').' : 'Todo lançamento do banco está conciliado com título ou classificado.' },
      { id: 'tsb', ok: tsb.length === 0, trava: false, txt: tsb.length ? (() => { const rc = tsb.filter(t => t.v > 0), pg = tsb.filter(t => t.v < 0), n = x => x.length.toLocaleString('pt-BR'), sm = x => rs(Math.abs(x.reduce((s, t) => s + t.v, 0)));
        return 'Títulos do Jacsys do mês que não apareceram no banco: ' + n(rc) + ' a receber (' + sm(rc) + ') e ' + n(pg) + ' a pagar (' + sm(pg) + '). Não impedem o fechamento: ficam listados nele, para baixar ou corrigir no Jacsys.'; })() : 'Nenhum título sem banco no mês.' }
    ];
    const r = {
      mes: m, gerado: new Date().toISOString(), ultimoExtrato: ult, contas, total: { ini: contas.reduce((s, c) => s + c.ini, 0), en: contas.reduce((s, c) => s + c.en, 0), sa: contas.reduce((s, c) => s + c.sa, 0), fim: om.total },
      linhas: O.linhas.map(l => [l[0], l[1], l[2], om.lin[l[1]] || 0]), fluxos: O.fluxos.map(f => [f, om.flx[f] || 0]), variacao: om.var, confere: om.confere,
      conc: { qtd: om.qtd, casados: om.casados, classificados: om.classificados, pendentes: om.pendentes, resolvido: om.resolvido },
      titulos: { receber: om.receber, recebido: om.recebido, pagar: om.pagar, pago: om.pago },
      checagens: chk, faltas, pendentes: pend, semBanco: tsb
    };
    r.pode = chk.every(c => c.ok || !c.trava);
    st.cache.set(m, r);
    return r;
  }

  /* ---------- desenho ---------- */
  function desenhar() {
    // meses
    let h = '<table class="r-tab fe-meses"><thead><tr><th>Mês</th><th>Situação</th><th class="n">Lançamentos</th><th class="n">Pendentes</th><th class="n">Saldo no fim do mês</th><th></th></tr></thead><tbody>';
    for (const m of st.meses.slice().reverse()) {
      const f = vivo(m), r = f ? f.resumo : retrato(m);
      const sit = f ? '<b class="ok">Fechado</b> por ' + esc(f.fechado_por) + ' em ' + quando(f.fechado_em) : r.pode ? '<b>Aberto · pode fechar</b>' : '<span class="nao">Aberto · ' + r.checagens.filter(c => !c.ok && c.trava).length + ' ponto(s) impedem</span>';
      h += '<tr class="' + (m === st.mes ? 'sel' : '') + '" data-mes="' + m + '"><th>' + nomeMes(m) + '</th><td>' + sit + '</td><td class="n">' + r.conc.qtd.toLocaleString('pt-BR') + '</td><td class="n">' + r.conc.pendentes + '</td><td class="n">' + rs(r.total.fim) + '</td><td class="acoes"><button class="btn mini" data-mes="' + m + '">Abrir</button></td></tr>';
    }
    $('feMeses').innerHTML = h + '</tbody></table>';
    desenharMes();
  }

  function desenharMes() {
    const m = st.mes, f = vivo(m), r = f ? f.resumo : retrato(m), agora = retrato(m);
    let h = '<div class="fe-cab"><h2 class="fe-tit">' + nomeMes(m) + '</h2><span class="esp"></span><button class="btn" data-f="excel">Baixar em Excel</button>';
    if (f) h += '<button class="btn" data-f="reabrir">Reabrir o mês</button>';
    else h += '<button class="btn forte" data-f="fechar"' + (r.pode ? '' : ' disabled title="Resolva os pontos marcados com ✖"') + '>Fechar o mês</button>';
    h += '</div>';
    if (f) {
      h += '<div class="fx-msg ok">✔ Fechado por ' + esc(f.fechado_por) + ' em ' + quando(f.fechado_em) + '. O mês está travado: a conciliação e o extrato dele não mudam até reabrir. Abaixo, o retrato guardado no fechamento.</div>';
      const dif = diferencas(f.resumo, agora);
      if (dif.length) h += '<div class="fx-msg nao">Depois do fechamento mudou (regra, título ou cadastro): ' + esc(dif.join(' · ')) + '. O retrato abaixo é o do fechamento.</div>';
    }
    const reab = st.fech.filter(x => x.mes.slice(0, 7) === m && x.reaberto_em);
    if (reab.length) h += '<p class="fx-nota">' + reab.map(x => 'Fechado por ' + esc(x.fechado_por) + ' em ' + quando(x.fechado_em) + ' e reaberto por ' + esc(x.reaberto_por) + ' em ' + quando(x.reaberto_em) + ' (motivo: ' + esc(x.motivo) + ')').join('<br>') + '</p>';
    // conferência
    h += '<h3 class="fe-sub">O mês pode fechar?</h3><ul class="fe-chk">' + r.checagens.map(c => '<li class="' + (c.ok ? 'ok' : c.trava ? 'nao' : 'aviso') + '"><span>' + (c.ok ? '✔' : c.trava ? '✖' : '!') + '</span>' + esc(c.txt) + (!c.ok && (c.id === 'pend') && !f ? ' <a href="#conciliar">Ir ao Conciliar</a>' : '') + '</li>').join('') + '</ul>';
    if (r.faltas.length) h += '<p class="fx-nota">Sem extrato: ' + esc(r.faltas.slice(0, 20).map(x => x.conta + ' ' + ddmm(x.d) + (x.o === 'sem extrato' ? '' : ' (' + x.o + ')')).join(', ')) + (r.faltas.length > 20 ? ' …' : '') + '</p>';
    // saldos por conta
    h += '<h3 class="fe-sub">Saldo por conta</h3><table class="fx-res"><thead><tr><th>Conta</th><th class="n">Fim do mês anterior</th><th class="n">Entradas</th><th class="n">Saídas</th><th class="n">Fim do mês (extrato)</th></tr></thead><tbody>' +
      r.contas.map(c => '<tr><th>' + esc(c.conta) + '</th><td class="n">' + rs(c.ini) + '</td><td class="n">' + rs(c.en) + '</td><td class="n neg">' + rs(c.sa) + '</td><td class="n">' + rs(c.fim) + '</td></tr>').join('') +
      '<tr class="forte"><th>Total nos bancos</th><td class="n">' + rs(r.total.ini) + '</td><td class="n">' + rs(r.total.en) + '</td><td class="n">' + rs(r.total.sa) + '</td><td class="n">' + rs(r.total.fim) + '</td></tr></tbody></table>';
    // fluxo do mês
    h += '<h3 class="fe-sub">Fluxo de caixa do mês (método direto)</h3><table class="fx-res"><tbody>';
    for (const [fl, v] of r.fluxos) {
      const ls = r.linhas.filter(l => l[2] === fl);
      h += '<tr class="fg"><th>' + esc(fl) + '</th><td class="n">' + rs(v) + '</td></tr>';
      if (!(ls.length === 1 && ls[0][1] === fl)) for (const l of ls) if (Math.abs(l[3]) >= 0.005) h += '<tr class="fi"><th>' + esc(l[1]) + '</th><td class="n">' + rs(l[3]) + '</td></tr>';
    }
    h += '<tr class="forte"><th>Variação do caixa no mês</th><td class="n">' + rs(r.variacao) + '</td></tr></tbody></table>';
    // conciliação
    const c = r.conc, t = r.titulos;
    h += '<h3 class="fe-sub">Conciliação do mês</h3><table class="fx-res"><tbody>' +
      '<tr><th>Lançamentos no banco</th><td class="n">' + c.qtd.toLocaleString('pt-BR') + '</td></tr><tr class="fi"><th>Casados com título</th><td class="n">' + c.casados.toLocaleString('pt-BR') + '</td></tr>' +
      '<tr class="fi"><th>Classificados sem título</th><td class="n">' + c.classificados.toLocaleString('pt-BR') + '</td></tr><tr class="fi"><th>Pendentes</th><td class="n">' + c.pendentes + '</td></tr>' +
      '<tr><th>Títulos a receber no mês / recebidos</th><td class="n">' + rs(t.receber) + ' / ' + rs(t.recebido) + '</td></tr><tr><th>Títulos a pagar no mês / pagos</th><td class="n">' + rs(t.pagar) + ' / ' + rs(t.pago) + '</td></tr></tbody></table>';
    if (r.pendentes.length) h += '<h3 class="fe-sub">Lançamentos do banco pendentes</h3><table class="fx-res"><thead><tr><th>Dia</th><th>Conta</th><th>Histórico</th><th class="n">Valor</th><th>Situação</th></tr></thead><tbody>' +
      r.pendentes.map(p => '<tr><td>' + ddmm(p.d) + '</td><td>' + esc(p.conta) + '</td><td>' + esc(p.h) + '</td><td class="n">' + rs(p.v) + '</td><td>' + esc(p.sit) + '</td></tr>').join('') + '</tbody></table>';
    if (r.semBanco.length) h += '<h3 class="fe-sub">Títulos sem banco no mês (' + r.semBanco.length.toLocaleString('pt-BR') + ')</h3><p class="fx-nota">A lista inteira vai no Excel. Abaixo, os 30 maiores.</p><table class="fx-res"><thead><tr><th>Tipo</th><th>Vencimento</th><th>Documento</th><th>Nome</th><th class="n">Valor</th></tr></thead><tbody>' +
      r.semBanco.slice().sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 30).map(x => '<tr><td>' + esc(x.tipo) + '</td><td>' + ddmm(x.venc) + '</td><td>' + esc(x.doc) + '</td><td>' + esc(x.nome) + '</td><td class="n">' + rs(x.v) + '</td></tr>').join('') + '</tbody></table>';
    $('feCorpo').innerHTML = h;
  }

  function diferencas(a, b) {
    const out = [], d = (x, y) => Math.abs((x || 0) - (y || 0)) >= 0.005;
    if (d(a.total.fim, b.total.fim)) out.push('saldo no fim do mês ' + rs(a.total.fim) + ' → ' + rs(b.total.fim));
    for (const l of a.linhas) { const w = (b.linhas.find(x => x[1] === l[1]) || [])[3]; if (d(l[3], w)) out.push(l[1] + ' ' + rs(l[3]) + ' → ' + rs(w || 0)); }
    if (a.conc.pendentes !== b.conc.pendentes) out.push('pendentes ' + a.conc.pendentes + ' → ' + b.conc.pendentes);
    if (a.semBanco.length !== b.semBanco.length) out.push('títulos sem banco ' + a.semBanco.length + ' → ' + b.semBanco.length);
    return out.slice(0, 8);
  }

  /* ---------- ações ---------- */
  async function fechar() {
    const r = retrato(st.mes);
    if (!r.pode) return;
    if (!confirm('Fechar ' + nomeMes(st.mes) + '?\n\nO retrato do mês fica guardado e o mês trava: nenhuma decisão de conciliação nem importação de extrato desse mês passa até alguém reabrir (com motivo).')) return;
    try {
      await A().rpc('fechar_mes', { p_empresa: A().db.empresa, p_mes: st.mes + '-01', p_resumo: r });
      aviso('Fechado: ' + nomeMes(st.mes) + '.', true); await carregar();
    } catch (e) { aviso('Não fechou: ' + e.message, false); }
  }
  async function reabrir() {
    const mot = prompt('Por que reabrir ' + nomeMes(st.mes) + '? (fica registrado)');
    if (mot == null) return;
    if (!mot.trim()) { aviso('Não reabriu: diga o motivo.', false); return; }
    try { await A().rpc('reabrir_mes', { p_empresa: A().db.empresa, p_mes: st.mes + '-01', p_motivo: mot }); aviso('Reaberto: ' + nomeMes(st.mes) + '.', true); await carregar(); }
    catch (e) { aviso('Não reabriu: ' + e.message, false); }
  }
  function excel() {
    const f = vivo(st.mes), r = f ? f.resumo : retrato(st.mes);
    const wb = XLSX.utils.book_new(), n2 = v => Math.round(v * 100) / 100;
    const res = [['Fechamento de ' + nomeMes(r.mes)], [f ? 'Fechado por ' + f.fechado_por + ' em ' + quando(f.fechado_em) : 'Mês aberto (retrato de ' + quando(r.gerado) + ')'], [],
      ['O mês pode fechar?'], ...r.checagens.map(c => [c.ok ? 'OK' : c.trava ? 'Impede' : 'Aviso', c.txt]), [],
      ['Conta', 'Fim do mês anterior', 'Entradas', 'Saídas', 'Fim do mês (extrato)'], ...r.contas.map(c => [c.conta, n2(c.ini), n2(c.en), n2(c.sa), n2(c.fim)]),
      ['Total nos bancos', n2(r.total.ini), n2(r.total.en), n2(r.total.sa), n2(r.total.fim)], [],
      ['Conciliação do mês'], ['Lançamentos no banco', r.conc.qtd], ['Casados com título', r.conc.casados], ['Classificados sem título', r.conc.classificados], ['Pendentes', r.conc.pendentes],
      ['Títulos a receber no mês', n2(r.titulos.receber)], ['  recebidos', n2(r.titulos.recebido)], ['Títulos a pagar no mês', n2(r.titulos.pagar)], ['  pagos', n2(r.titulos.pago)]];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(res), 'Resumo');
    const fl = [['Ordem', 'Linha do caixa', 'Fluxo', 'Valor']].concat(r.linhas.map(l => [l[0], l[1], l[2], n2(l[3])]), [[], ['', 'Variação do caixa no mês', '', n2(r.variacao)]]);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fl), 'Fluxo do mês');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Dia', 'Conta', 'Histórico', 'Valor', 'Situação']].concat(r.pendentes.map(p => [p.d, p.conta, p.h, n2(p.v), p.sit]))), 'Pendentes do banco');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Tipo', 'Vencimento', 'Dia no banco', 'Documento', 'Nome', 'Valor']].concat(r.semBanco.map(x => [x.tipo, x.venc, x.dia, x.doc, x.nome, n2(x.v)]))), 'Títulos sem banco');
    XLSX.writeFile(wb, 'Fechamento_' + (A().db.nome || 'Scario') + '_' + r.mes + (f ? '' : '_aberto') + '.xlsx');
  }
  function aviso(t, ok) { const a = $('feAviso'); a.hidden = false; a.className = 'fx-msg ' + (ok ? 'ok' : 'nao'); a.textContent = (ok ? '✔ ' : '✖ ') + t; clearTimeout(aviso.t); aviso.t = setTimeout(() => { a.hidden = true; }, 12000); A().aviso(ok ? 'Feito' : 'Não feito', t, !ok); }

  $('feMeses').addEventListener('click', e => { const t = e.target.closest('[data-mes]'); if (!t) return; st.mes = t.dataset.mes; desenhar(); $('feCorpo').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('feCorpo').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; if (b.dataset.f === 'fechar') fechar(); else if (b.dataset.f === 'reabrir') reabrir(); else if (b.dataset.f === 'excel') excel(); });
  $('feAtualizar').addEventListener('click', () => { Conciliar.invalidar(); carregar(); });

  window.Fechamento = {
    abrir() { $('feOlho').textContent = $('olho').textContent; carregar(); },
    retrato: m => retrato(m)
  };
})();
