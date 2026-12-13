/* Prova da carga: importa os mesmos arquivos que a planilha v4.9 tem gravados e compara a base, linha a linha.
   Uso: node testes/carga_contra_planilha.js <pasta dos arquivos originais> <base_v49.json> <config.json>
     base_v49.json = lançamentos e títulos extraídos da planilha (fora do repositório)
     config.json   = { contas:{numero:nome}, horiz, liqIgnCob:[], liqIgnConta:[] } (fora do repositório) */
const fs = require('fs'), path = require('path');
const XLSX = require('../vendor/xlsx.full.min.js'), L = require('../js/leitores.js'), C = require('../js/carga.js');
const [pasta, arqBase, arqCfg] = process.argv.slice(2);
const gab = JSON.parse(fs.readFileSync(arqBase, 'utf8')), cfg = JSON.parse(fs.readFileSync(arqCfg, 'utf8'));

const todos = [];
(function anda(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) anda(p); else todos.push(p); } })(pasta);
const usadosLan = new Set(gab.lan.map(l => l[7])), usadosTit = new Set(gab.tit.map(t => t[12]));
const naBase = todos.filter(p => usadosLan.has(path.basename(p)) || usadosTit.has(path.basename(p)));
const faltam = [...usadosLan, ...usadosTit].filter(n => !todos.some(p => path.basename(p) === n));
console.log('arquivos na pasta:', todos.length, '| citados na planilha:', usadosLan.size + usadosTit.size, '| achados:', naBase.length, '| não achados:', faltam.length);
if (faltam.length) console.log('  não achados:', faltam.join(' ; '));

// ordem: extratos primeiro (pelo nome, que começa pela data), depois os relatórios pela data do nome
const ordem = naBase.slice().sort((a, b) => {
  const ea = usadosLan.has(path.basename(a)) ? 0 : 1, eb = usadosLan.has(path.basename(b)) ? 0 : 1;
  if (ea !== eb) return ea - eb;
  const da = L.dataBase(path.basename(a), 0), dbb = L.dataBase(path.basename(b), 0);
  return da < dbb ? -1 : da > dbb ? 1 : path.basename(a) < path.basename(b) ? -1 : 1;
});

const lan = {};          // conta -> lançamentos ativos
let tit = [];            // títulos ativos
const log = console.warn; console.warn = () => {}; console.error = () => {};
for (const p of ordem) {
  const nome = path.basename(p);
  let dIni = '';
  for (const c in lan) for (const l of lan[c]) if (!dIni || l.d < dIni) dIni = l.d;
  if (dIni) dIni = new Date(Date.parse(dIni + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
  const ctx = Object.assign({ nome, modificado: fs.statSync(p).mtimeMs, dIni }, cfg);
  const reg = L.registros(XLSX, new Uint8Array(fs.readFileSync(p)), ctx);
  if (reg.classe === 'extrato') {
    if (!(reg.conta in cfg.contas)) { console.log('  conta fora do cadastro:', reg.conta, nome); continue; }
    const base = lan[reg.conta] || (lan[reg.conta] = []);
    const r = C.extrato(base, reg.conta, reg.lancs);
    const fora = new Set(r.fora);
    lan[reg.conta] = base.filter(b => !fora.has(b)).concat(r.inserir.map(l => Object.assign({ arq: nome }, l)));
  } else if (reg.classe === 'foto') {
    const tipos = new Set(reg.passos.map(x => x.tipo));
    const r = C.foto(tit.filter(t => tipos.has(t.tipo)), reg);
    const fora = new Set(r.fora);
    tit = tit.filter(t => !fora.has(t)).concat(r.inserir.map(t => Object.assign({ arq: nome }, t)));
  } else if (reg.classe === 'liquidadas') {
    const r = C.liquidadas(tit.filter(t => t.tipo === 'Liquidado'), reg, null);
    const fora = new Set(r.fora);
    tit = tit.filter(t => !fora.has(t)).concat(r.inserir.map(t => Object.assign({ arq: nome }, t)));
  } else console.log('  não lido:', nome, reg.erro || '');
}
console.warn = log;

// comparação linha a linha, como conjunto com repetição
function compara(rotulo, meus, deles) {
  const m = new Map();
  for (const k of deles) m.set(k, (m.get(k) || 0) + 1);
  let iguais = 0; const sobra = [];
  for (const k of meus) { const n = m.get(k) || 0; if (n > 0) { m.set(k, n - 1); iguais++; } else sobra.push(k); }
  const falta = []; for (const [k, n] of m) for (let i = 0; i < n; i++) falta.push(k);
  console.log(rotulo.padEnd(34), 'planilha', String(deles.length).padStart(7), '| sistema', String(meus.length).padStart(7), '| iguais', String(iguais).padStart(7),
    '| só no sistema', sobra.length, '| só na planilha', falta.length);
  return { sobra, falta };
}
const f2 = v => (Math.round(v * 100) / 100).toFixed(2);
const meusLan = [];
for (const c in lan) for (const l of lan[c]) meusLan.push([cfg.contas[c], l.d, l.h, l.doc, f2(l.v), f2(l.sd), l.prov ? 'prov' : 'def'].map(x => String(x).trim()).join('|'));
const delesLan = gab.lan.map(l => [l[0], l[1], l[2], l[3], f2(l[4]), f2(l[5]), l[6].startsWith('-') ? 'prov' : 'def'].join('|'));
let ruim = 0;
const rl = compara('Lançamentos', meusLan, delesLan); ruim += rl.sobra.length + rl.falta.length;
for (const tipo of [...new Set(gab.tit.map(t => t[0]))].sort()) {
  // o gabarito foi extraído da planilha sem os espaços das pontas de cada campo
  const meus = tit.filter(t => t.tipo === tipo).map(t => [t.d, t.doc, t.nome, t.hist, t.cen, t.cj, t.cob, t.plano, f2(t.v), t.mov].map(x => String(x).trim()).join('|'));
  const deles = gab.tit.filter(t => t[0] === tipo).map(t => [t[1], t[2], t[3], t[4], t[5], t[6], t[7], t[8], f2(t[9]), t[10]].join('|'));
  const r = compara('Títulos: ' + tipo, meus, deles); ruim += r.sobra.length + r.falta.length;
  if (process.env.MOSTRA && (r.sobra.length || r.falta.length)) {
    console.log('   só no sistema :', r.sobra.slice(0, 4)); console.log('   só na planilha:', r.falta.slice(0, 4));
  }
}
if (process.env.MOSTRA && (rl.sobra.length || rl.falta.length)) { console.log('   lan só no sistema :', rl.sobra.slice(0, 6)); console.log('   lan só na planilha:', rl.falta.slice(0, 6)); }
console.log('\ndiferenças:', ruim);
process.exit(ruim ? 1 : 0);
