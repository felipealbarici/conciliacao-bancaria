/* Prova da tela Conciliar: passa a base da v4.9 no formato em que ela sai do Supabase (conta pelo número, decisões
   pela chave do lançamento) pelo entrada.js e pelo motor, e compara com o resultado da planilha.
   Também gera o SQL que leva o cadastro e as decisões da v4.9 para a base (fora do repositório).
   node testes/conciliar_contra_planilha.js <motor_v49.json> <config.json> [saida_seed.sql] */
const fs = require('fs'), path = require('path');
const M = require(path.join(__dirname, '..', 'js', 'motor.js'));
const E = require(path.join(__dirname, '..', 'js', 'entrada.js'));
const g = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const cfg = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const p = g.plano;
// chave do título na planilha: tipo|doc|nome|hist|serial Excel|valor com vírgula|mov[#n]; na base: data ISO e valor com ponto
function tidDaPlanilha(tid) {
  if (!tid || tid.slice(0, 5) === 'LOTE|') return tid || '';
  const ps = tid.split('|');
  if (ps.length < 7 || !/^\d+$/.test(ps[4])) return tid;
  ps[4] = M.isoDe(+ps[4]);
  ps[5] = (+ps[5].replace(/\./g, '').replace(',', '.')).toFixed(2);
  return ps.join('|');
}
const plano = { linhas: p.linhas, contas: p.contas, contaJ: p.contaJ, depara: p.depara, feriados: p.feriados,
  tol: { pct: p.tol.W9, min: p.tol.W10, lote: p.tol.W11, cent: p.tol.W13 }, regras: p.regras, aprendido: p.aprendido,
  // Plano e regras AA9:AA16 da v4.9 (motivos da diferença)
  motivos: ['Taxa de cartão', 'Juros/multa recebidos', 'Crédito do cliente', 'Uso de crédito do cliente', 'Desconto concedido', 'Pagamento parcial', 'Data de crédito diferente', 'Outro'] };
const numDe = {}; for (const [n, nome] of Object.entries(cfg.contas)) numDe[nome] = n;

// como a base devolve
const lanRows = g.lan.map((r, i) => [i + 1, numDe[r[0]], r[1], r[4], r[5], r[6], r[7]]);
const titRows = g.tit.map((r, k) => [k + 1, tidDaPlanilha(r[17]), r[0], r[1], r[2], r[3], r[4], r[6], r[7], r[8], r[9], r[10]]);
const vistos = new Map(), chaves = [];
for (const r of g.lan) { const b = E.chaveLan(r[0], r[1], r[5], r[4], r[6]); const n = (vistos.get(b) || 0) + 1; vistos.set(b, n); chaves.push(b + '#' + n); }
const decRows = [];
g.lan.forEach((r, i) => { if (r[16]) decRows.push([chaves[i], r[16], tidDaPlanilha(r[25] || ''), r[27] || '', r[28] || '', r[26] || '', r[17] || '', r[18] || '']); });

const ent = E.montar(lanRows, titRows, cfg.contas, plano, decRows);
const t0 = Date.now();
const R = M.conciliar(ent);
const ms = Date.now() - t0;

let falhas = 0;
function compara(rot, n, f) {
  const dif = [];
  for (let i = 0; i < n; i++) { const d = f(i); if (d) dif.push(d); }
  console.log((dif.length ? 'FALHA ' : 'OK    ') + rot + ': ' + (n - dif.length) + ' de ' + n + ' iguais');
  if (dif.length) { falhas++; for (const d of dif.slice(0, 8)) console.log('       ', d); }
}
compara('chaves únicas', 1, () => new Set(chaves).size !== chaves.length && 'repetidas: ' + (chaves.length - new Set(chaves).size));
compara('lançamentos · situação', g.lan.length, i => R.lan[i].sit !== g.lan[i][11] && [i, g.lan[i][4], 'planilha=' + g.lan[i][11], 'motor=' + R.lan[i].sit].join(' | '));
compara('lançamentos · título casado', g.lan.length, i => (R.lan[i].tid || '') !== tidDaPlanilha(g.lan[i][25] || '') && [i, 'planilha=' + g.lan[i][25], 'motor=' + R.lan[i].tid].join(' | '));
compara('lançamentos · linha do caixa', g.lan.length, i => R.lan[i].lin !== g.lan[i][8] && [i, 'planilha=' + g.lan[i][8], 'motor=' + R.lan[i].lin].join(' | '));
compara('lançamentos · centro', g.lan.length, i => R.lan[i].cen !== g.lan[i][10] && [i, 'planilha=' + g.lan[i][10], 'motor=' + R.lan[i].cen].join(' | '));
compara('títulos · título sem banco em novembro', 1, () => { const n = R.tit.filter(t => t.sit === 'Título sem banco' && t.dia.slice(0, 7) === '2026-11').length, q = g.tit.filter(r => r[15] === 'Título sem banco' && String(r[14]).slice(0, 7) === '2026-11').length; return n !== q && 'planilha=' + q + ' motor=' + n; });
compara('títulos · situação', g.tit.length, t => R.tit[t].sit !== g.tit[t][15] && [t, 'planilha=' + g.tit[t][15], 'motor=' + R.tit[t].sit].join(' | '));
const grp = {}; for (const x of R.lan) grp[x.grp] = (grp[x.grp] || 0) + 1;
console.log('\nmotor em ' + ms + ' ms · ' + decRows.length + ' decisões à mão · grupos:', grp);

// a planilha guardou a data da decisão com dia e mês trocados (03/12 virou 12/03), às vezes como número de série do Excel
function quandoDecidiu(s) {
  if (!s) return '';
  let iso, hora = '12:00';
  if (/^\d+(\.\d+)?$/.test(String(s))) {
    const ms = Date.UTC(1899, 11, 30) + Math.round(+s * 86400000), d = new Date(ms);
    iso = d.toISOString().slice(0, 10); hora = d.toISOString().slice(11, 16);
  } else iso = String(s).slice(0, 10);
  const [a, m, d] = iso.split('-');
  return (+d <= 12 && +d === 12 ? a + '-' + d + '-' + m : iso) + ' ' + hora + ':00-03';
}
for (const r of decRows) r[7] = quandoDecidiu(r[7]);

const conv = decRows.filter(r => r[2] && r[2].slice(0, 5) !== 'LOTE|').map(r => r[2]);
console.log('decisões com título (não lote): ' + conv.length + ' · todas acham o título: ' + conv.every(t => ent.tit.some(x => x.id === t)));
if (process.argv[4]) {
  const q = s => "'" + String(s).replace(/'/g, "''") + "'";
  let sql = '-- Cadastro e decisões à mão da planilha v4.9 (Plano e regras + coluna Decisão da Conciliar). Fora do repositório.\n' +
    "insert into public.cadastro (empresa_id, plano, atualizado_por) select id, " + q(JSON.stringify(plano)) + "::jsonb, 'planilha v4.9' from public.empresas where nome = 'Scario'\n" +
    "  on conflict (empresa_id) do update set plano = excluded.plano, atualizado_em = now(), atualizado_por = excluded.atualizado_por;\n" +
    "insert into public.decisoes (empresa_id, chave_lan, dec, tid, linha, centro, obs, por_email, em)\nselect e.id, v.* from public.empresas e, (values\n";
  sql += decRows.map(r => '  (' + [q(r[0]), q(r[1]), q(r[2]), q(r[3]), q(r[4]), q(r[5]), q(r[6] || 'planilha v4.9'),
    (r[7] ? q(r[7]) + '::timestamptz' : 'now()')].join(', ') + ')').join(',\n');
  sql += "\n) v(chave_lan, dec, tid, linha, centro, obs, por_email, em)\nwhere e.nome = 'Scario'\n" +
    '  and not exists (select 1 from public.decisoes d where d.empresa_id = e.id and d.chave_lan = v.chave_lan and d.desfeita_em is null);\n';
  fs.writeFileSync(process.argv[4], sql, 'utf8');
  fs.writeFileSync(process.argv[4].replace(/\.sql$/, '.json'), JSON.stringify({ plano, dec: decRows.map(r => r.map((v, i) => i === 6 && !v ? 'planilha v4.9' : v)) }), 'utf8');
  console.log('seed: ' + process.argv[4] + ' (' + decRows.length + ' decisões)');
}
console.log('falhas: ' + falhas);
process.exit(falhas ? 1 : 0);
