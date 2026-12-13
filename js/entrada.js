/* Entrada do motor: transforma o que vem da base (lançamentos, títulos, cadastro, decisões) no formato do motor.js.
   O lançamento é identificado pela chave conta|data|documento|histórico|valor#ocorrência, que não muda quando
   o extrato diário é trocado pelo mensal; o título, pela chave gravada na importação.
   lanRows = [[id, contaNumero, data, historico, documento, valor, saldo]]
   titRows = [[id, chave, tipo, data, documento, nome, historico, conta_erp, cobranca, plano, valor, movimento]]
   decRows = [[chave_lan, dec, tid, linha, centro, obs, por_email, em]] */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Entrada = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const chaveLan = (conta, d, doc, h, v) => conta + '|' + d + '|' + String(doc || '').trim() + '|' + String(h || '').trim() + '|' + (+v).toFixed(2);

  function montar(lanRows, titRows, contas, plano, decRows) {
    const vistos = new Map();
    const lan = lanRows.map(r => {
      const conta = contas[r[1]] || r[1];
      const base = chaveLan(conta, r[2], r[4], r[3], r[5]);
      const n = (vistos.get(base) || 0) + 1; vistos.set(base, n);
      return { id: base + '#' + n, bid: r[0], numero: r[1], conta, d: r[2], h: r[3] || '', doc: r[4] || '', v: +r[5], saldo: r[6] == null ? null : +r[6] };
    });
    const tit = titRows.map(r => ({ id: r[1], tipo: r[2], d: r[3], doc: r[4] || '', nome: r[5] || '', hist: r[6] || '', cj: r[7] || '', cob: r[8] || '',
      plano: r[9] || '', v: +r[10], mov: r[11] }));
    const decisoes = new Map();
    for (const r of decRows || []) decisoes.set(r[0], { dec: r[1], tid: r[2] || '', lmao: r[3] || '', cmao: r[4] || '', obs: r[5] || '', por: r[6] || '', em: r[7] || '' });
    return { lan, tit, plano, decisoes };
  }

  return { montar, chaveLan };
});
