/* Prova da tela Fluxo de caixa: roda motor + fluxo.js sobre a base da v4.9 e compara, célula a célula, com os
   valores que a aba Tesouraria da planilha mostra (exportados por exp_tes.py para tesouraria_v49.json).
   node testes/fluxo_contra_planilha.js <motor_v49.json> <config.json> <tesouraria_v49.json> */
const fs = require('fs'), path = require('path');
const M = require(path.join(__dirname, '..', 'js', 'motor.js'));
const E = require(path.join(__dirname, '..', 'js', 'entrada.js'));
const F = require(path.join(__dirname, '..', 'js', 'fluxo.js'));
const g = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const cfg = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const tes = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
const c = tes.cells, p = g.plano;
function tidDaPlanilha(tid) {
  if (!tid || tid.slice(0, 5) === 'LOTE|') return tid || '';
  const ps = tid.split('|');
  if (ps.length < 7 || !/^\d+$/.test(ps[4])) return tid;
  ps[4] = M.isoDe(+ps[4]); ps[5] = (+ps[5].replace(/\./g, '').replace(',', '.')).toFixed(2);
  return ps.join('|');
}
const plano = { linhas: p.linhas, contas: p.contas, contaJ: p.contaJ, depara: p.depara, feriados: p.feriados,
  tol: { pct: p.tol.W9, min: p.tol.W10, lote: p.tol.W11, cent: p.tol.W13 }, regras: p.regras, aprendido: p.aprendido,
  gravame: tes.gravame };
const numDe = {}; for (const [n, nome] of Object.entries(cfg.contas)) numDe[nome] = n;
const lanRows = g.lan.map((r, i) => [i + 1, numDe[r[0]], r[1], r[4], r[5], r[6], r[7]]);
const titRows = g.tit.map((r, k) => [k + 1, tidDaPlanilha(r[17]), r[0], r[1], r[2], r[3], r[4], r[6], r[7], r[8], r[9], r[10]]);
const vistos = new Map(), chaves = [];
for (const r of g.lan) { const b = E.chaveLan(r[0], r[1], r[5], r[4], r[6]); const n = (vistos.get(b) || 0) + 1; vistos.set(b, n); chaves.push(b + '#' + n); }
const decRows = [];
g.lan.forEach((r, i) => { if (r[16]) decRows.push([chaves[i], r[16], tidDaPlanilha(r[25] || ''), r[27] || '', r[28] || '', r[26] || '', r[17] || '', r[18] || '']); });
const ent = E.montar(lanRows, titRows, cfg.contas, plano, decRows);
const R = M.conciliar(ent);
const t0 = Date.now();
const O = F.montar(ent, R, c.C6);
const ms = Date.now() - t0;

const letra = n => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
let n = 0, ruins = [];
const ve = (cel, v) => { n++; const e = c[cel] === undefined || c[cel] === '' ? 0 : c[cel]; if (typeof e !== 'number' || Math.abs(e - (v || 0)) > 0.005) ruins.push(cel + ' planilha=' + e + ' sistema=' + v); };
function bloco(rot, f) { const a = n, b = ruins.length; f(); console.log((ruins.length > b ? 'FALHA ' : 'OK    ') + rot + ': ' + (n - a - (ruins.length - b)) + ' de ' + (n - a) + ' iguais'); for (const r of ruins.slice(b, b + 6)) console.log('       ', r); }

const linRow = {}; for (let r = 30; r <= 70; r++) if (typeof c['B' + r] === 'string') linRow[c['B' + r]] = r;
bloco('resumo do dia e do mês (C10:E20)', () => {
  const s = O.res;
  ve('C10', s.receber.dia); ve('D10', s.receber.mes); ve('E10', s.receber.resto); ve('C11', s.recebido.dia); ve('D11', s.recebido.mes);
  ve('C12', s.faltaReceber.dia); ve('D12', s.faltaReceber.mes); ve('C13', s.pagar.dia); ve('D13', s.pagar.mes); ve('E13', s.pagar.resto);
  ve('C14', s.pago.dia); ve('D14', s.pago.mes); ve('C15', s.faltaPagar.dia); ve('D15', s.faltaPagar.mes);
  ve('C16', s.entSemTit.dia); ve('D16', s.entSemTit.mes); ve('C17', s.saiSemTit.dia); ve('D17', s.saiSemTit.mes);
  ve('C18', s.caixa); ve('C19', s.variacao.dia); ve('D19', s.variacao.mes); ve('C20', s.pendentes.dia); ve('D20', s.pendentes.mes);
});
bloco('fluxo dia a dia (E28:DU70, ' + O.dias.length + ' dias)', () => {
  O.dias.forEach((d, x) => {
    const L = letra(5 + x);
    if (c[L + '28'] !== d.d) { ruins.push(L + '28 dia planilha=' + c[L + '28'] + ' sistema=' + d.d); return; }
    ve(L + '30', d.ini);
    for (const [, nome, fl] of O.linhas) if (linRow[nome]) ve(L + linRow[nome], d.lin[nome]);
    for (const fl of O.fluxos) if (linRow[fl]) ve(L + linRow[fl], d.flx[fl]);
    ve(L + '65', d.var); ve(L + '66', d.fim);
    if (d.real) { ve(L + '67', d.extrato); ve(L + '68', d.dif); ve(L + '69', d.pendE); ve(L + '70', d.pendS); }
  });
});
bloco('realizado no mês e projetado 90 dias (C30:D70)', () => {
  for (const [k, o] of [['C', O.realizado], ['D', O.projetado]]) {
    ve(k + '30', o.ini); ve(k + '65', o.var); ve(k + '66', o.fim);
    for (const [, nome] of O.linhas) if (linRow[nome]) ve(k + linRow[nome], o.lin[nome]);
    for (const fl of O.fluxos) if (linRow[fl]) ve(k + linRow[fl], o.flx[fl]);
  }
  ve('C67', O.realizado.extrato); ve('C68', O.realizado.dif); ve('C69', O.realizado.pendE); ve('C70', O.realizado.pendS);
});
const mRow = {}; for (let r = 76; r <= 141; r++) if (typeof c['B' + r] === 'string') mRow[c['B' + r]] = mRow[c['B' + r]] || r;
bloco('mês a mês (C75:' + letra(2 + O.meses.length) + '141)', () => {
  O.meses.forEach((m, x) => {
    const L = letra(3 + x);
    if (String(c[L + '75']).slice(0, 7) !== m.m) { ruins.push(L + '75 mês planilha=' + c[L + '75'] + ' sistema=' + m.m); return; }
    for (const [, nome] of O.linhas) ve(L + mRow[nome], m.lin[nome]);
    for (const fl of O.fluxos) ve(L + mRow[fl], m.flx[fl]);
    ve(L + '110', m.var);
    for (let r = 113; r <= 128; r++) if (c['B' + r]) ve(L + r, m.conta[c['B' + r]]);
    ve(L + '129', m.total); ve(L + '130', m.confere);
    ve(L + '133', m.qtd); ve(L + '134', m.casados); ve(L + '135', m.classificados); ve(L + '136', m.pendentes); ve(L + '137', m.resolvido);
    ve(L + '138', m.receber); ve(L + '139', m.recebido); ve(L + '140', m.pagar); ve(L + '141', m.pago);
  });
});
bloco('saldo por conta no dia (C146:F161)', () => {
  for (let r = 146; r <= 161; r++) {
    const nome = c['B' + r]; if (!nome) continue;
    const o = O.contas.find(x => x.conta === nome); if (!o) { ruins.push('B' + r + ' conta ' + nome + ' não está no sistema'); continue; }
    ve('C' + r, o.ant); ve('D' + r, o.en); ve('E' + r, o.sa); ve('F' + r, o.fim);
  }
});
console.log('\nmensagem da planilha: ' + c.B24);
console.log('sistema: falta receber ' + O.res.faltaReceber.mes.toFixed(0) + ' · falta pagar ' + O.res.faltaPagar.mes.toFixed(0) + ' · pendentes ' + O.res.pendentes.mes + ' · contas que não batem ' + O.res.contasNaoBatemAte);
console.log('títulos até: ' + JSON.stringify(O.res.titulosAte) + ' · planilha: ' + c.B26.slice(0, 160));
console.log('fluxo em ' + ms + ' ms · ' + (ruins.length ? 'FALHAS ' + ruins.length : 'tudo igual: ' + n + ' células'));
process.exit(ruins.length ? 1 : 0);
