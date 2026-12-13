/* Carga: o que cada arquivo acrescenta e o que ele tira da base.
   Regras portadas da planilha v4.9 (ProcessaExtrato, TiraProvisorios, IncluiFoto, ProcessaLiquidadas), sem mudar regra.
   Nada aqui fala com o banco de dados: recebe a base ativa e os registros do arquivo, devolve o que sai e o que entra. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Carga = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const r2 = v => Math.round(v * 100) / 100;
  const f2 = v => r2(v).toFixed(2);
  const mais = (m, k, n) => m.set(k, (m.get(k) || 0) + (n == null ? 1 : n));

  const chaveLan = (conta, l) => conta + '|' + l.d + '|' + l.doc + '|' + l.h + '|' + f2(l.v);
  const chaveTit = t => t.tipo + '|' + t.doc + '|' + t.nome + '|' + t.hist + '|' + t.d + '|' + f2(t.v) + '|' + t.mov;

  /* ---------- extrato ----------
     base  = lançamentos ativos da conta: { id, d, h, doc, v, sd, prov }
     lancs = lançamentos do arquivo, na ordem do arquivo: { d, h, doc, v, sd, prov, lin }
     Regras:
       - arquivo com mais linhas definitivas de um dia do que a base troca o dia inteiro;
       - arquivo que começa onde o dia gravado termina (parte 2 de uma exportação) completa o dia;
       - dia gravado igual ou mais completo: o arquivo não acrescenta nada nesse dia;
       - provisório ("Últimos Lançamentos") só fica enquanto o dia não tem extrato definitivo. */
  function extrato(base, conta, lancs) {
    const K = l => chaveLan(conta, l);
    const dKey = new Map(), dKeyP = new Map();
    const cntIn = new Map(), cntInP = new Map(), cntSt = new Map(), cntStP = new Map();
    const inIni = {}, inFim = {}, stIni = {}, stFim = {}, stIniP = {}, stFimP = {};
    const cad = (dic, d, sv) => mais(dic[d] || (dic[d] = new Map()), sv);
    // ponta da cadeia de saldos: o saldo de "a" que não aparece em "b"
    const ponta = (a, b) => { if (!a) return ''; for (const k of a.keys()) if (!b || !b.has(k)) return k; return ''; };

    for (const l of lancs) {
      if (!l.prov) { mais(cntIn, l.d); cad(inIni, l.d, f2(l.sd - l.v)); cad(inFim, l.d, f2(l.sd)); }
      else mais(cntInP, l.d);
    }
    for (const b of base) {
      if (!b.prov) { mais(dKey, K(b)); mais(cntSt, b.d); cad(stIni, b.d, f2(b.sd - b.v)); cad(stFim, b.d, f2(b.sd)); }
      else { mais(dKeyP, K(b)); mais(cntStP, b.d); cad(stIniP, b.d, f2(b.sd - b.v)); cad(stFimP, b.d, f2(b.sd)); }
    }

    const dCont = new Set(), dProm = new Set(), dSkip = new Set(), dTroca = new Set(), dSkipP = new Set(), dTrocaP = new Set();
    for (const d of cntIn.keys()) {
      const p = ponta(inIni[d], inFim[d]);
      if (!cntSt.has(d) && cntStP.has(d)) {
        // dia gravado só como provisório: se o arquivo continua de onde ele termina, vira definitivo e soma
        if (p !== '' && p === ponta(stFimP[d], stIniP[d]) && p !== ponta(stIniP[d], stFimP[d])) { dProm.add(d); dCont.add(d); }
        else if (cntIn.get(d) < cntStP.get(d)) dSkip.add(d);
      }
      if (cntSt.has(d)) {
        if (p === ponta(stFim[d], stIni[d]) && p !== ponta(stIni[d], stFim[d]) && p !== '') dCont.add(d);
        else if (cntIn.get(d) > cntSt.get(d)) dTroca.add(d);
        else dSkip.add(d);
      }
    }
    for (const d of cntInP.keys()) {
      if (cntSt.has(d) || cntIn.has(d)) dSkipP.add(d);
      else if (cntStP.has(d)) { if (cntInP.get(d) > cntStP.get(d)) dTrocaP.add(d); else dSkipP.add(d); }
    }

    const fora = [], inserir = [], vivos = [];
    for (const b of base) {
      if (b.prov && dProm.has(b.d)) {            // provisório que vira definitivo: sai a linha provisória, entra a mesma como definitiva
        mais(dKeyP, K(b), -1); mais(dKey, K(b));
        fora.push(b);
        inserir.push({ d: b.d, h: b.h, doc: b.doc, v: b.v, sd: b.sd, prov: false, lin: b.lin || 0, promovido: true });
      } else if (b.prov && dTrocaP.has(b.d)) { mais(dKeyP, K(b), -1); fora.push(b); }
      else if (!b.prov && dTroca.has(b.d)) { mais(dKey, K(b), -1); fora.push(b); }
      else vivos.push(b);
    }

    const locD = new Map();
    let novos = 0;
    for (const l of lancs) {
      const k = K(l);
      if (!l.prov) {
        mais(locD, k);
        if (dSkip.has(l.d)) continue;
        if (dCont.has(l.d)) { mais(dKey, k); inserir.push(l); novos++; }
        else if (locD.get(k) > (dKey.get(k) || 0)) { dKey.set(k, locD.get(k)); inserir.push(l); novos++; }
      } else if (!dSkipP.has(l.d)) { mais(dKeyP, k); inserir.push(l); novos++; }
    }

    // dia que já tem extrato definitivo não fica com lançamento provisório
    const comDef = new Set();
    for (const b of vivos) if (!b.prov) comDef.add(b.d);
    for (const l of inserir) if (!l.prov) comDef.add(l.d);
    for (const b of vivos) if (b.prov && comDef.has(b.d)) fora.push(b);
    const entra = inserir.filter(l => !(l.prov && comDef.has(l.d)));

    const dias = lancs.map(l => l.d);
    return {
      fora, inserir: entra,
      resumo: { linhas: lancs.length, novos, de: dias.reduce((m, d) => (d < m ? d : m), dias[0] || ''), ate: dias.reduce((m, d) => (d > m ? d : m), ''),
                trocados: dTroca.size, completados: dCont.size }
    };
  }

  /* ---------- relatório que é uma foto (a pagar, a receber, cartões, Cielo) ----------
     Cada foto substitui a anterior do mesmo tipo, sem perder o que já venceu e saiu da lista:
     sai da base o título do tipo que voltou no arquivo novo (mesma chave) ou que vence entre o corte e o último
     vencimento do arquivo novo. Corte = 1º dia que o arquivo cobre; sem ele, a data do relatório.
     base = títulos ativos dos tipos envolvidos: { id, tipo, chave, d } */
  function foto(base, arq) {
    const novo = arq.titulos, cnt = new Map(), ids = new Set();
    for (const t of novo) {
      let k = chaveTit(t);
      const n = mais(cnt, k).get(k);
      if (n > 1) k += '#' + n;
      t.chave = k; ids.add(k);
    }
    const fora = [], saiu = new Set();
    for (const p of arq.passos) {
      let fim = '';
      const chaves = p.soRetira ? new Set() : ids;
      if (!p.soRetira) for (const t of novo) if (t.tipo === p.tipo && t.d > fim) fim = t.d;
      const lim = p.corte || arq.db;
      for (const b of base) {
        if (b.tipo !== p.tipo || saiu.has(b)) continue;
        if (chaves.has(b.chave) || (b.d >= lim && (!fim || b.d <= fim))) { fora.push(b); saiu.add(b); }
      }
    }
    return { fora, inserir: novo, resumo: { linhas: novo.length, novos: novo.length } };
  }

  /* ---------- liquidadas ----------
     Não são foto: somam-se às já importadas, e o mesmo título não entra duas vezes.
     base = títulos "Liquidado" ativos: { id, chave, v };  usados = chaves já ligadas a um lançamento do banco */
  function liquidadas(base, arq, usados) {
    const ex = new Map(), fora = [], inserir = [];
    for (const b of base) {
      if (arq.retirar.has(b.chave) && !(usados && usados.has(b.chave))) fora.push(b);   // baixa com vale já importada sai
      else ex.set(b.chave, b);
    }
    let atualizados = 0;
    for (const t of arq.titulos) {
      const e = ex.get(t.chave);
      if (!e) { inserir.push(t); ex.set(t.chave, t); }
      else if (Math.abs(e.v - t.v) > 0.004) {
        // título já importado: o valor passa a incluir o crédito do cliente (a chave não muda)
        if (e.id) { fora.push(e); inserir.push(t); ex.set(t.chave, t); }
        else { e.v = t.v; e.hist = t.hist; }
        atualizados++;
      }
    }
    return { fora, inserir, resumo: { linhas: arq.titulos.length, novos: inserir.length, atualizados } };
  }

  return { extrato, foto, liquidadas, chaveLan, chaveTit };
});
