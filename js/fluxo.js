/* Fluxo de caixa — porte da aba Tesouraria da v4.9 (GravaSaldos + fórmulas), sem mudar regra.
   Realizado = extrato: cada lançamento entra na linha do caixa que a conciliação deu (Motor), no dia do banco.
   Projetado = títulos do Jacsys que ainda contam (proj = 1), no dia em que caem no banco (vencimento em fim de
   semana ou feriado: próximo dia útil), na linha do título, com sinal (saída negativa).
   Recebíveis da Cielo retidos em garantia (plano.gravame): somam no cartão e saem em "Garantia de recebíveis",
   como na v4.9 (Plano e regras AC:AD). Saldo de cada conta no dia = cadeia de saldos do extrato.

   montar({ lan, tit, plano }, R, dia)   lan/tit/plano = Entrada.montar; R = Motor.conciliar; dia = 'aaaa-mm-dd' ou vazio
   (vazio = último dia com extrato). Devolve tudo o que a tela mostra, já somado. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Fluxo = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BASE = Date.UTC(1899, 11, 30);
  const serial = iso => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - BASE) / 86400000);
  const isoDe = n => new Date(BASE + n * 86400000).toISOString().slice(0, 10);
  const primeiro = n => serial(isoDe(n).slice(0, 8) + '01');
  const fimMes = n => { const s = isoDe(n); const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7), 0)); return Math.round((d.getTime() - BASE) / 86400000); };
  const r2 = v => Math.round(v * 100) / 100;
  const CONC = 'Conciliado com título';

  // abertura e fechamento de cada conta em cada dia (o saldo que não é ponto de partida de outro lançamento do dia)
  function saldos(lan, contasOrd) {
    const grupos = new Map();
    lan.forEach((l, i) => { const k = l.conta + '|' + String(serial(l.d)).padStart(6, '0'); (grupos.get(k) || grupos.set(k, []).get(k)).push(i); });
    const ks = [...grupos.keys()].sort();
    const dia = new Map(), prim = new Map(), fe = new Map();
    let dMin = Infinity, dMax = -Infinity;
    for (const k of ks) {
      const cl = grupos.get(k), conta = k.slice(0, k.lastIndexOf('|')), d = +k.slice(k.lastIndexOf('|') + 1);
      let en = 0, sa = 0;
      const ini = new Map(), fim = new Map();
      for (const i of cl) {
        const v = +lan[i].v, s = +lan[i].saldo || 0;
        if (v >= 0) en += v; else sa += v;
        ini.set((s - v).toFixed(2), 1); fim.set(s.toFixed(2), 1);
      }
      let ab = null, f = null;
      for (const c of ini.keys()) if (!fim.has(c)) ab = +c;
      for (const c of fim.keys()) if (!ini.has(c)) f = +c;
      if (ab === null) ab = (+lan[cl[0]].saldo || 0) - +lan[cl[0]].v;
      if (f === null) f = +lan[cl[cl.length - 1]].saldo || 0;
      const bate = Math.abs(f - (ab + en + sa)) <= 1;
      dia.set(conta + '|' + d, { conta, d, ab, en, sa, fe: f, bate });
      fe.set(conta + '|' + d, f);
      if (!prim.has(conta)) prim.set(conta, ab);
      if (d < dMin) dMin = d; if (d > dMax) dMax = d;
    }
    // caixa por conta em cada dia corrido: último saldo conhecido; antes do 1º dia da conta, a abertura dele
    const serie = { d0: 0, n: 0, total: [], conta: {} };
    if (!isFinite(dMin)) return { dia, serie, dMin: null, dMax: null };
    const d0 = primeiro(dMin) - 1;
    serie.d0 = d0; serie.n = dMax - d0 + 1;
    const ult = {};
    for (const c of contasOrd) { ult[c] = prim.has(c) ? prim.get(c) : 0; serie.conta[c] = []; }
    for (let x = 0; x < serie.n; x++) {
      const d = d0 + x; let t = 0;
      for (const c of contasOrd) { if (fe.has(c + '|' + d)) ult[c] = fe.get(c + '|' + d); serie.conta[c].push(ult[c]); t += ult[c]; }
      serie.total.push(t);
    }
    return { dia, serie, dMin, dMax };
  }
  // LOOKUP do Excel na série: maior dia <= d; antes do início, 0
  const busca = (serie, arr, d) => { if (!serie.n || d < serie.d0) return 0; const x = Math.min(d - serie.d0, serie.n - 1); return arr[x]; };

  function montar(ent, R, diaIso) {
    const plano = ent.plano || {};
    const linhas = (plano.linhas || []).slice().sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'pt', { numeric: true }));
    const fluxos = []; for (const l of linhas) if (!fluxos.includes(l[2])) fluxos.push(l[2]);
    const linCartao = (linhas.find(l => l[0] === '1.01') || [])[1], linGarantia = (linhas.find(l => /^Garantia de receb/i.test(l[1])) || [])[1];
    const contasOrd = (plano.contas || []).map(c => c[1]);
    const grav = new Map(); for (const g of plano.gravame || []) grav.set(serial(g[0]), (grav.get(serial(g[0])) || 0) + +g[1]);

    const S = saldos(ent.lan, contasOrd);
    if (S.dMax === null) return { vazio: true };
    const dMax = S.dMax;
    const D = diaIso ? serial(diaIso) : dMax;
    const m0 = primeiro(D), mF = fimMes(D);
    const tot = d => busca(S.serie, S.serie.total, d);

    // ---- lançamentos e títulos indexados
    const L = ent.lan.map((l, i) => ({ d: serial(l.d), v: +l.v, conta: l.conta, lin: R.lan[i].lin, flx: R.lan[i].flx, grp: R.lan[i].grp, i }));
    const T = ent.tit.map((t, k) => ({ d: serial(R.tit[k].dia), v: +t.v, vs: t.mov === 'Saída' ? -t.v : +t.v, mov: t.mov, lin: R.tit[k].lin, proj: R.tit[k].proj, grp: R.tit[k].grp, tipo: t.tipo, venc: t.d, k }));

    // ---- resumo do dia e do mês
    const somaT = (mov, f) => T.reduce((s, t) => s + (t.mov === mov && f(t) ? t.v : 0), 0);
    const noDia = t => t.d === D, noMes = t => t.d >= m0 && t.d <= D, resto = t => t.d > D && t.d <= mF;
    const prev = t => t.proj === 1, conc = t => t.grp === CONC;
    const res = {
      receber: { dia: somaT('Entrada', t => prev(t) && noDia(t)), mes: somaT('Entrada', t => prev(t) && noMes(t)), resto: somaT('Entrada', t => prev(t) && resto(t)) },
      recebido: { dia: somaT('Entrada', t => conc(t) && noDia(t)), mes: somaT('Entrada', t => conc(t) && noMes(t)) },
      pagar: { dia: somaT('Saída', t => prev(t) && noDia(t)), mes: somaT('Saída', t => prev(t) && noMes(t)), resto: somaT('Saída', t => prev(t) && resto(t)) },
      pago: { dia: somaT('Saída', t => conc(t) && noDia(t)), mes: somaT('Saída', t => conc(t) && noMes(t)) }
    };
    res.faltaReceber = { dia: res.receber.dia - res.recebido.dia, mes: res.receber.mes - res.recebido.mes };
    res.faltaPagar = { dia: res.pagar.dia - res.pago.dia, mes: res.pagar.mes - res.pago.mes };
    const somaL = f => L.reduce((s, x) => s + (f(x) ? x.v : 0), 0);
    const semTit = x => x.grp !== CONC && x.flx !== 'Movimento entre contas';
    res.entSemTit = { dia: somaL(x => x.v > 0 && semTit(x) && x.d === D), mes: somaL(x => x.v > 0 && semTit(x) && x.d >= m0 && x.d <= D) };
    res.saiSemTit = { dia: -somaL(x => x.v < 0 && semTit(x) && x.d === D), mes: -somaL(x => x.v < 0 && semTit(x) && x.d >= m0 && x.d <= D) };
    res.caixa = tot(D);
    res.variacao = { dia: tot(D) - tot(D - 1), mes: tot(D) - tot(m0 - 1) };
    res.pendentes = { dia: L.filter(x => x.grp === 'Pendente' && x.d === D).length, mes: L.filter(x => x.grp === 'Pendente' && x.d >= m0 && x.d <= D).length };
    const diasConta = [...S.dia.values()];
    res.extratoNoDia = diasConta.some(x => x.d === D);
    res.contasNaoBatemDia = diasConta.filter(x => x.d === D && !x.bate).length;
    res.contasNaoBatemAte = diasConta.filter(x => x.d <= D && !x.bate).length;
    res.tudo = Math.round(res.faltaReceber.mes) === 0 && Math.round(res.faltaPagar.mes) === 0 && res.pendentes.mes === 0 && res.contasNaoBatemAte === 0;
    const ultVenc = tipo => T.reduce((m, t) => t.tipo === tipo && t.venc > m ? t.venc : m, '');
    res.titulosAte = { pagar: ultVenc('A pagar'), boletos: ultVenc('A receber - boletos'), cartoes: ultVenc('A receber - cartões') };

    // ---- fluxo dia a dia: 1º do mês até o dia + 90
    const realL = new Map(), projT = new Map(), pendE = new Map(), pendS = new Map();
    const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
    for (const x of L) {
      add(realL, x.lin + '|' + x.d, x.v);
      if (x.grp === 'Pendente') add(x.v > 0 ? pendE : pendS, x.d, x.v);
    }
    for (const t of T) if (t.proj === 1) add(projT, t.lin + '|' + t.d, t.vs);
    const dias = [];
    for (let d = m0; d <= D + 90; d++) dias.push(d);
    const real = d => d <= D && d <= dMax;
    const valor = (lin, d) => {
      if (real(d)) {
        let v = realL.get(lin + '|' + d) || 0;
        if (lin === linCartao) v += grav.get(d) || 0;
        if (lin === linGarantia) v -= grav.get(d) || 0;
        return v;
      }
      return projT.get(lin + '|' + d) || 0;
    };
    const dd = dias.map(d => ({ d: isoDe(d), real: real(d), lin: {}, flx: {}, var: 0 }));
    dd.forEach((c, x) => {
      const d = dias[x];
      for (const [, nome, f] of linhas) { const v = valor(nome, d); c.lin[nome] = v; c.flx[f] = (c.flx[f] || 0) + v; c.var += v; }
      c.ini = x === 0 ? tot(d - 1) : dd[x - 1].fim;
      c.fim = c.ini + c.var;
      if (c.real) { c.extrato = tot(d); c.dif = r2(c.extrato - c.fim); c.pendE = pendE.get(d) || 0; c.pendS = pendS.get(d) || 0; }
    });
    const reais = dd.filter(c => c.real), projs = dd.filter(c => !c.real);
    const somaCols = cs => { const o = { lin: {}, flx: {}, var: 0 }; for (const c of cs) { for (const k in c.lin) o.lin[k] = (o.lin[k] || 0) + c.lin[k]; for (const k in c.flx) o.flx[k] = (o.flx[k] || 0) + c.flx[k]; o.var += c.var; } return o; };
    const realizado = somaCols(reais), projetado = somaCols(projs);
    realizado.ini = reais.length ? reais[0].ini : null; realizado.fim = reais.length ? reais[reais.length - 1].fim : null;
    realizado.extrato = reais.length ? reais[reais.length - 1].extrato : null;
    realizado.dif = reais.reduce((s, c) => s + c.dif, 0);
    realizado.pendE = reais.reduce((s, c) => s + c.pendE, 0); realizado.pendS = reais.reduce((s, c) => s + c.pendS, 0);
    projetado.ini = projs.length ? projs[0].ini : null; projetado.fim = projs.length ? projs[projs.length - 1].fim : null;

    // ---- mês a mês (do 1º ao último mês com extrato)
    const meses = [];
    for (let m = primeiro(S.dMin); m <= dMax; m = fimMes(m) + 1) meses.push(m);
    const mm = meses.map(m => {
      const f = fimMes(m), o = { m: isoDe(m).slice(0, 7), lin: {}, flx: {}, var: 0, conta: {}, total: 0 };
      for (const [, nome, fl] of linhas) {
        let v = 0;
        for (const x of L) if (x.lin === nome && x.d >= m && x.d <= f) v += x.v;
        if (nome === linCartao || nome === linGarantia) { let g = 0; for (const [d, gv] of grav) if (d >= m && d <= f) g += gv; v += nome === linCartao ? g : -g; }
        o.lin[nome] = v; o.flx[fl] = (o.flx[fl] || 0) + v; o.var += v;
      }
      for (const c of contasOrd) { o.conta[c] = busca(S.serie, S.serie.conta[c], f); o.total += o.conta[c]; }
      const doMes = L.filter(x => x.d >= m && x.d <= f);
      o.qtd = doMes.length; o.casados = doMes.filter(x => x.grp === CONC).length;
      o.classificados = doMes.filter(x => x.grp === 'Classificado sem título').length; o.pendentes = doMes.filter(x => x.grp === 'Pendente').length;
      o.resolvido = o.qtd ? 1 - o.pendentes / o.qtd : 0;
      const tm = t => t.proj === 1 && t.d >= m && t.d <= f;
      o.receber = somaT('Entrada', tm); o.recebido = somaT('Entrada', t => tm(t) && conc(t));
      o.pagar = somaT('Saída', tm); o.pago = somaT('Saída', t => tm(t) && conc(t));
      return o;
    });
    mm.forEach((o, x) => { o.confere = r2(o.total - (x === 0 ? tot(meses[0] - 1) : mm[x - 1].total) - o.var); });

    // ---- saldo por conta no dia
    const contas = contasOrd.map(c => {
      const ant = busca(S.serie, S.serie.conta[c], D - 1), dc = S.dia.get(c + '|' + D);
      const en = dc ? dc.en : 0, sa = dc ? dc.sa : 0;
      return { conta: c, ant, en, sa, fim: ant + en + sa, bate: dc ? dc.bate : true, temExtrato: !!dc };
    });

    return { vazio: false, dia: isoDe(D), ultimo: isoDe(dMax), primeiro: isoDe(S.dMin), linhas, fluxos, res, dias: dd, realizado, projetado, meses: mm, contas };
  }

  // lançamentos (realizado) ou títulos (projetado) de uma célula do fluxo, para abrir o número
  function abrir(ent, R, out, diaIso, linha) {
    const col = out.dias.find(c => c.d === diaIso);
    if (!col) return [];
    if (col.real) return ent.lan.map((l, i) => ({ l, r: R.lan[i] })).filter(o => o.l.d === diaIso && o.r.lin === linha);
    return ent.tit.map((t, k) => ({ t, r: R.tit[k] })).filter(o => o.r.dia === diaIso && o.r.lin === linha && o.r.proj === 1);
  }

  return { montar, abrir, saldos };
});
