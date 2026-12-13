/* Prova do motor: roda o Conciliar sobre a mesma base, as mesmas regras e as mesmas decisões da planilha v4.9
   e compara, linha a linha, a situação, o título casado, a linha do caixa e o centro de cada lançamento,
   e a situação e a linha de cada título.
   node testes/motor_contra_planilha.js <motor_v49.json>      (json tirado da planilha, fora do repositório) */
const fs = require('fs'), path = require('path');
const M = require(path.join(__dirname, '..', 'js', 'motor.js'));
const g = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const p = g.plano;
const plano = { linhas: p.linhas, contas: p.contas, contaJ: p.contaJ, depara: p.depara, feriados: p.feriados,
  tol: { pct: p.tol.W9, min: p.tol.W10, lote: p.tol.W11, cent: p.tol.W13 }, regras: p.regras, aprendido: p.aprendido };
const lan = g.lan.map(r => ({ id: r[24], conta: r[0], d: r[1], h: r[4], doc: r[5], v: r[6], saldo: r[7] }));
const tit = g.tit.map(r => ({ id: r[17], tipo: r[0], d: r[1], doc: r[2], nome: r[3], hist: r[4], cj: r[6], cob: r[7], plano: r[8], v: r[9], mov: r[10] }));
const decisoes = new Map();
for (const r of g.lan) if (r[16]) decisoes.set(r[24], { dec: r[16], tid: r[25], lmao: r[27], cmao: r[28], por: r[17], em: r[18], obs: r[26] });

const t0 = Date.now();
const R = M.conciliar({ lan, tit, plano, decisoes });
const ms = Date.now() - t0;

let falhas = 0;
function compara(rot, n, f) {
  const dif = [];
  for (let i = 0; i < n; i++) { const d = f(i); if (d) dif.push(d); }
  console.log((dif.length ? 'FALHA ' : 'OK    ') + rot + ': ' + (n - dif.length) + ' de ' + n + ' iguais');
  if (dif.length) { falhas++; for (const d of dif.slice(0, 8)) console.log('       ', d); }
}
const num = v => (v === null || v === undefined || v === '') ? null : Math.round(+v * 100) / 100;
compara('lançamentos · situação', lan.length, i => R.lan[i].sit !== g.lan[i][11] && [i, g.lan[i][4], g.lan[i][6], 'planilha=' + g.lan[i][11], 'motor=' + R.lan[i].sit].join(' | '));
compara('lançamentos · título casado', lan.length, i => (R.lan[i].tid || '') !== (g.lan[i][25] || '') && [i, g.lan[i][11], 'planilha=' + g.lan[i][25], 'motor=' + R.lan[i].tid].join(' | '));
compara('lançamentos · linha do caixa', lan.length, i => R.lan[i].lin !== g.lan[i][8] && [i, g.lan[i][4], 'planilha=' + g.lan[i][8], 'motor=' + R.lan[i].lin].join(' | '));
compara('lançamentos · centro', lan.length, i => R.lan[i].cen !== g.lan[i][10] && [i, g.lan[i][0], 'planilha=' + g.lan[i][10], 'motor=' + R.lan[i].cen].join(' | '));
compara('lançamentos · diferença', lan.length, i => num(R.lan[i].dif) !== num(g.lan[i][29]) && !(num(R.lan[i].dif) === null && num(g.lan[i][29]) === 0) && !(num(R.lan[i].dif) === 0 && num(g.lan[i][29]) === null) && [i, g.lan[i][11], 'planilha=' + g.lan[i][29], 'motor=' + R.lan[i].dif].join(' | '));
compara('títulos · situação', tit.length, t => R.tit[t].sit !== g.tit[t][15] && [t, g.tit[t][0], g.tit[t][1], g.tit[t][9], 'planilha=' + g.tit[t][15], 'motor=' + R.tit[t].sit].join(' | '));
compara('títulos · linha do caixa', tit.length, t => R.tit[t].lin !== g.tit[t][16] && [t, g.tit[t][0], g.tit[t][8], 'planilha=' + g.tit[t][16], 'motor=' + R.tit[t].lin].join(' | '));
compara('títulos · dia', tit.length, t => R.tit[t].dia !== g.tit[t][14] && [t, g.tit[t][0], g.tit[t][1], 'planilha=' + g.tit[t][14], 'motor=' + R.tit[t].dia].join(' | '));

const quadro = {};
for (const x of R.lan) quadro[x.sit] = (quadro[x.sit] || 0) + 1;
console.log('\nmotor em ' + ms + ' ms · lançamentos por situação:');
for (const [k, v] of Object.entries(quadro).sort((a, b) => b[1] - a[1])) console.log('   ' + String(v).padStart(6) + '  ' + k);
console.log('\nfalhas: ' + falhas);
process.exit(falhas ? 1 : 0);
