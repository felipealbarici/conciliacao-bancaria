/* Teste do reconhecimento: lê todos os arquivos de uma pasta (e subpastas) e mostra o que foi identificado.
   Uso: node testes/reconhecer_pasta.js "C:\caminho\da\pasta"
   Os arquivos ficam fora do repositório; aqui só fica o código. */
const fs = require('fs');
const path = require('path');
const XLSX = require('../vendor/xlsx.full.min.js');
const L = require('../js/leitores.js');

const raiz = process.argv[2];
if (!raiz) { console.error('Informe a pasta.'); process.exit(1); }

const arquivos = [];
(function anda(p) {
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    const f = path.join(p, e.name);
    if (e.isDirectory()) anda(f); else arquivos.push(f);
  }
})(raiz);

const br = v => (v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const dm = s => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '');
const cont = {};
let nFecha = 0, nNao = 0;
for (const f of arquivos.sort()) {
  const r = L.ler(XLSX, new Uint8Array(fs.readFileSync(f)));
  cont[r.nome] = (cont[r.nome] || 0) + 1;
  if (r.fecha === true) nFecha++; else if (r.fecha === false) nNao++;
  console.log([
    path.basename(f).slice(0, 58).padEnd(58), r.nome.padEnd(18), String(r.conta).padEnd(9),
    (dm(r.de) + '-' + dm(r.ate)).padEnd(11), String(r.linhas).padStart(6), br(r.soma).padStart(16),
    r.fecha === true ? 'fecha' : r.fecha === false ? 'NAO FECHA (' + r.quebras + ')' : '', r.obs
  ].join(' | '));
}
console.log('\nResumo:', JSON.stringify(cont), '| saldo fecha:', nFecha, '| não fecha:', nNao, '| arquivos:', arquivos.length);
