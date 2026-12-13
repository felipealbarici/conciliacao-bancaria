/* Teste dos formatos de texto: converte arquivos reais (.xls/.xlsx) em CSV (;), CSV (,) e TXT (tabulação)
   em memória e confere que o reconhecimento dá o mesmo resultado; depois testa um OFX fictício.
   Uso: node testes/texto_e_ofx.js arquivo1 arquivo2 ...   (os arquivos ficam fora do repositório) */
const fs = require('fs'), path = require('path');
const XLSX = require('../vendor/xlsx.full.min.js'), L = require('../js/leitores.js');
const enc = new TextEncoder();
let falhas = 0;
const igual = (a, b) => ['nome', 'conta', 'de', 'ate', 'linhas', 'soma', 'fecha', 'saldoFinal'].every(k => a[k] === b[k]);
for (const f of process.argv.slice(2)) {
  const u8 = new Uint8Array(fs.readFileSync(f));
  const base = L.ler(XLSX, u8);
  const wb = XLSX.read(u8, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  for (const k in ws) {                       // datas como um sistema brasileiro exporta: dd/mm/aaaa
    const c = ws[k];
    if (c && c.t === 'd') { const d = new Date(c.v).toISOString(); c.w = d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4); }
  }
  for (const [rot, FS] of [['csv ;', ';'], ['csv ,', ','], ['txt tab', '\t']]) {
    const t = XLSX.utils.sheet_to_csv(ws, { FS, rawNumbers: true });
    const r = L.ler(XLSX, enc.encode(t));
    const ok = igual(base, r);
    if (!ok) falhas++;
    console.log((ok ? 'OK   ' : 'FALHA') + ' | ' + rot.padEnd(8) + '| ' + path.basename(f).slice(0, 46).padEnd(46) + ' | ' + r.nome + ' ' + r.conta + ' ' + r.linhas + ' ' + r.soma + ' ' + r.fecha + (ok ? '' : '  (xls: ' + base.nome + ' ' + base.linhas + ' ' + base.soma + ' ' + base.fecha + ')'));
  }
  // mesma coisa em Windows-1252, como muitos sistemas exportam
  const t = XLSX.utils.sheet_to_csv(ws, { FS: ';', rawNumbers: true });
  const r = L.ler(XLSX, new Uint8Array(Buffer.from(t, 'latin1')));
  const ok = igual(base, r); if (!ok) falhas++;
  console.log((ok ? 'OK   ' : 'FALHA') + ' | csv 1252| ' + path.basename(f).slice(0, 46).padEnd(46) + ' | ' + r.nome + ' ' + r.linhas + ' ' + r.soma);
}
const ofx = `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>0237<ACCTID>99999-9<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261101<DTEND>20261104
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261103120000[-3:BRT]<TRNAMT>500.00<FITID>1<MEMO>TESTE A</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261103<TRNAMT>-200,00<FITID>2<MEMO>TESTE B</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261104<TRNAMT>100.00<FITID>3<MEMO>TESTE C</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>1400.00<DTASOF>20261104</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
const o = L.ler(XLSX, enc.encode(ofx));
const okO = o.nome === 'Extrato Bradesco' && o.conta === '99999-9' && o.linhas === 3 && o.soma === 400 && o.saldoFinal === 1400 && o.saldoInicial === 1000 && o.de === '2026-11-03' && o.ate === '2026-11-04' && o.fecha === null;
if (!okO) falhas++;
console.log((okO ? 'OK   ' : 'FALHA') + ' | ofx     | fictício | ' + JSON.stringify({ nome: o.nome, conta: o.conta, linhas: o.linhas, soma: o.soma, ini: o.saldoInicial, fim: o.saldoFinal, de: o.de, ate: o.ate }));
const lixo = L.ler(XLSX, enc.encode('qualquer texto\nsem formato conhecido\n'));
const okL = lixo.tipo === 'desconhecido'; if (!okL) falhas++;
console.log((okL ? 'OK   ' : 'FALHA') + ' | txt     | texto solto | ' + lixo.nome);
console.log('\nfalhas:', falhas);
process.exit(falhas ? 1 : 0);
