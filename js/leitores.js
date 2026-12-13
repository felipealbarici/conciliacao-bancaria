/* Reconhecimento e leitura dos arquivos importados.
   Cada arquivo é reconhecido pelo conteúdo (cabeçalho), nunca pelo nome.
   Regras portadas da planilha v4.9 (Sub Processa, ProcessaExtrato, SafraParaBradesco, ProcessaCielo). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Leitores = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const txt = v => (v == null ? '' : String(v).trim());
  const r2 = v => Math.round(v * 100) / 100;

  function num(v) {
    if (typeof v === 'number') return v;
    let s = txt(v);
    if (!s) return 0;
    s = s.replace(/R\$| |\s/g, '');
    let neg = false;
    if (s.includes('-')) { neg = true; s = s.replace(/-/g, ''); }
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/\+/g, '');
    const iv = s.lastIndexOf(','), ip = s.lastIndexOf('.');
    if (iv >= 0 && ip >= 0) s = iv > ip ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (iv >= 0) s = /^\d{1,3}(,\d{3}){2,}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = parseFloat(s);
    return isNaN(n) ? 0 : (neg ? -n : n);
  }

  function dataISO(v) {
    if (v instanceof Date) return isNaN(v) ? '' : v.toISOString().slice(0, 10);
    if (typeof v === 'number') {
      if (v < 20000 || v > 80000) return '';
      return new Date(Math.round((Math.floor(v) - 25569) * 86400000)).toISOString().slice(0, 10);
    }
    const s = txt(v);
    const ok = (a, me, d) => (+me >= 1 && +me <= 12 && +d >= 1 && +d <= 31 ? a + '-' + me + '-' + d : '');
    let m = s.match(/^(\d{2})[\/.-](\d{2})[\/.-](\d{4})/);
    if (m) return ok(m[3], m[2], m[1]);
    m = s.match(/^(\d{2})\/(\d{2})\/(\d{2})(?!\d)/);
    if (m) return ok('20' + m[3], m[2], m[1]);
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return ok(m[1], m[2], m[3]);
    m = s.match(/^(20\d{2})(\d{2})(\d{2})/);
    return m ? ok(m[1], m[2], m[3]) : '';
  }

  /* texto do arquivo, ou null quando é planilha do Excel, PDF, imagem ou outro binário */
  function texto(u8) {
    const b = u8;
    if ((b[0] === 0xD0 && b[1] === 0xCF) || (b[0] === 0x50 && b[1] === 0x4B)) return null;             // xls, xlsx
    if ((b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) || (b[0] === 0x89 && b[1] === 0x50) ||
        (b[0] === 0xFF && b[1] === 0xD8) || (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46)) return null; // pdf, png, jpg, gif
    for (let i = 0; i < Math.min(2000, b.length); i++) if (b[i] === 0) return null;
    let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); }
    catch (e) { t = new TextDecoder('windows-1252').decode(b); }
    return t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t;
  }

  /* csv e txt: separador descoberto pelas primeiras linhas (; tabulação | ,), aspas respeitadas */
  function linhasDeTexto(t) {
    const amostra = t.slice(0, 200000).split(/\r\n|\n|\r/).filter(l => l.trim()).slice(0, 80);
    let sep = null, melhor = 0;
    for (const c of [';', '\t', '|', ',']) {
      const n = amostra.filter(l => l.includes(c)).length;
      if (n > melhor) { melhor = n; sep = c; }
    }
    const linhas = [];
    let lin = [], cel = '', aspas = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (aspas) {
        if (ch === '"') { if (t[i + 1] === '"') { cel += '"'; i++; } else aspas = false; }
        else cel += ch;
      } else if (ch === '"' && cel === '') aspas = true;
      else if (sep !== null && ch === sep) { lin.push(cel); cel = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && t[i + 1] === '\n') i++;
        lin.push(cel); linhas.push(lin); lin = []; cel = '';
      } else cel += ch;
    }
    if (cel !== '' || lin.length) { lin.push(cel); linhas.push(lin); }
    return linhas;
  }

  /* abre o arquivo (xls, xlsx, html disfarçado de xls, csv, txt) e devolve as linhas */
  function abrir(XLSX, u8) {
    const ini = new TextDecoder('latin1').decode(u8.subarray(0, 300));
    const ole = u8[0] === 0xD0 && u8[1] === 0xCF, zip = u8[0] === 0x50 && u8[1] === 0x4B;
    const html = /^\s*(<\?xml[^>]*>\s*)?<(html|table|!doctype)/i.test(ini);
    if (!ole && !zip && !html) {
      const t = texto(u8);
      if (t === null) throw new Error('formato');              // PDF, imagem e outros binários não são lidos
      return linhasDeTexto(t);
    }
    let wb;
    if (html) {
      wb = XLSX.read(new TextDecoder('utf-8').decode(u8), { type: 'string', raw: true });
    } else {
      wb = XLSX.read(u8, { type: 'array', cellDates: false, cellFormula: false, cellHTML: false, cellText: false, cellStyles: false, sheets: 0 });
    }
    const linhas = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' });
    // arquivo HTML traz uma tabela por bloco: o Excel mostra todas numa aba só, então juntamos na ordem
    return html ? [].concat(...wb.SheetNames.map(linhas)) : linhas(wb.SheetNames[0]);
  }

  const vazio = (tipo, nome) => ({
    tipo, nome, conta: '', de: '', ate: '', linhas: 0, soma: 0,
    entradas: null, saidas: null, saldoInicial: null, saldoFinal: null, fecha: null, dias: null, obs: ''
  });

  /* ---------- extrato Bradesco ---------- */
  function linhaBradesco(a) {
    for (let r = 0; r < Math.min(20, a.length); r++) {
      const x = a[r];
      if (x.length >= 6 && txt(x[0]) === 'Data' && txt(x[1]).startsWith('Lan') && txt(x[5]).startsWith('Saldo')) return r;
    }
    return -1;
  }

  function fechaCadeia(lan, res) {
    // lan: [{d, v, sd, prov}] na ordem do arquivo. Confere saldo anterior + valor = saldo, linha a linha.
    const dias = {};
    let ent = 0, sai = 0, ant = null, quebras = 0;
    for (const l of lan) {
      const dia = dias[l.d] || (dias[l.d] = { n: 0, ok: true, prov: !!l.prov });
      dia.n++;
      if (l.prov) continue;
      if (l.v >= 0) ent += l.v; else sai += l.v;
      if (ant !== null && Math.abs(r2(ant + l.v) - r2(l.sd)) > 0.005) { dia.ok = false; quebras++; }
      ant = l.sd;
    }
    const def = lan.filter(l => !l.prov);
    if (def.length) {
      res.saldoInicial = r2(def[0].sd - def[0].v);
      res.saldoFinal = r2(def[def.length - 1].sd);
      res.entradas = r2(ent); res.saidas = r2(sai);
      res.fecha = quebras === 0 && Math.abs(r2(res.saldoInicial + ent + sai) - res.saldoFinal) <= 0.005;
      res.quebras = quebras;
    }
    res.dias = dias;
  }

  function lerBradesco(a, hr) {
    const res = vazio('extrato', 'Extrato Bradesco');
    for (let r = 0; r <= hr; r++) {
      const s = String(a[r][0] == null ? '' : a[r][0]);
      const p = s.indexOf('Conta:');
      if (p >= 0) res.conta = s.slice(p + 6).trim().split(' ')[0];
    }
    const lan = [];
    let prov = false, ultMain = '';
    for (let r = hr + 1; r < a.length; r++) {
      const x = a[r], a1 = txt(x[0]);
      if (/ltimos Lan/i.test(a1)) prov = true;
      if (/Futuros|Saldos Invest/i.test(a1)) break;
      const d = dataISO(x[0]), h = txt(x[1]);
      if (d && !h.startsWith('SALDO') && (txt(x[3]) !== '' || txt(x[4]) !== '')) {
        if (prov && d <= ultMain) continue;
        if (!prov && d > ultMain) ultMain = d;
        lan.push({ d, v: num(x[3]) + num(x[4]), sd: num(x[5]), prov });
      }
    }
    fim(res, lan);
    if (!res.conta) res.obs = 'Conta não encontrada';
    return res;
  }

  function fim(res, lan) {
    res.linhas = lan.length;
    if (!lan.length) { res.obs = 'Sem lançamentos'; return; }
    res.de = lan.reduce((m, l) => (l.d < m ? l.d : m), lan[0].d);
    res.ate = lan.reduce((m, l) => (l.d > m ? l.d : m), lan[0].d);
    res.soma = r2(lan.reduce((s, l) => s + l.v, 0));
    res.provisorias = lan.filter(l => l.prov).length;
    fechaCadeia(lan, res);
  }

  /* ---------- extrato Safra (HTML exportado como .xls) ---------- */
  function linhaSafra(a) {
    let eh = false;
    for (let r = 0; r < Math.min(15, a.length) && !eh; r++)
      for (const c of a[r]) if (/Banco Safra/i.test(String(c))) { eh = true; break; }
    if (!eh) return -1;
    for (let r = 0; r < Math.min(80, a.length); r++)
      for (let c = 0; c < a[r].length - 1; c++)
        if (txt(a[r][c]) === 'Data' && txt(a[r][c + 1]).startsWith('Situa')) return r;
    return -1;
  }

  function lerSafra(a, hr) {
    const res = vazio('extrato', 'Extrato Safra');
    const col = {};
    a[hr].forEach((v, c) => {
      const s = txt(v);
      if (s === 'Data') col.d = c;
      else if (s.startsWith('Situa')) col.s = c;
      else if (s.startsWith('Tipo')) col.t = c;
      else if (s === 'Lançamento') col.l = c;
      else if (s === 'Valor') col.v = c;
      else if (s === 'Saldo') col.sd = c;
    });
    if (col.d == null || col.v == null || col.l == null) { res.obs = 'Colunas não encontradas'; return res; }
    let yF = 0, mF = 0;
    for (let r = 0; r <= hr; r++) for (const c of a[r]) {
      const s = String(c == null ? '' : c);
      let m = s.match(/Conta\s*0*([0-9]+-[0-9])/i);
      if (!res.conta && m) res.conta = m[1];
      m = s.match(/a\s+([0-9]{2})\/([0-9]{2})\/([0-9]{4})/);
      if (!yF && /Per/i.test(s) && m) { mF = +m[2]; yF = +m[3]; }
    }
    if (!yF) { const h = new Date(); yF = h.getFullYear(); mF = h.getMonth() + 1; }
    const itens = [], saldoDia = {};
    for (let r = hr + 1; r < a.length; r++) {
      const x = a[r];
      if (col.s != null && txt(x[col.s]).slice(0, 4).toLowerCase() !== 'real') continue;
      let dd = 0, mm = 0;
      const v = x[col.d];
      if (typeof v === 'number' && v > 0) { const iso = dataISO(v); dd = +iso.slice(8, 10); mm = +iso.slice(5, 7); }
      else { const m = txt(v).match(/^(\d{2})\/(\d{2})/); if (m) { dd = +m[1]; mm = +m[2]; } }
      if (!dd) continue;
      const yy = mm > mF ? yF - 1 : yF;
      const d = yy + '-' + String(mm).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
      if (col.t != null && txt(x[col.t]).toLowerCase() === 'saldo') { if (col.sd != null) saldoDia[d] = num(x[col.sd]); continue; }
      const val = num(x[col.v]);
      if (val === 0) continue;
      itens.push({ d, v: val });
    }
    itens.reverse();                                   // o Safra lista do mais novo para o mais antigo
    itens.sort((p, q) => (p.d < q.d ? -1 : p.d > q.d ? 1 : 0));
    res.linhas = itens.length;
    if (!itens.length) { res.obs = 'Sem lançamentos'; return res; }
    res.de = itens[0].d; res.ate = itens[itens.length - 1].d;
    res.soma = r2(itens.reduce((s, l) => s + l.v, 0));
    res.entradas = r2(itens.filter(l => l.v > 0).reduce((s, l) => s + l.v, 0));
    res.saidas = r2(itens.filter(l => l.v < 0).reduce((s, l) => s + l.v, 0));
    // conferência: saldo do dia anterior + movimento do dia = saldo do dia (onde o arquivo traz os dois saldos)
    const dias = {}, datas = Object.keys(saldoDia).sort();
    for (const l of itens) (dias[l.d] || (dias[l.d] = { n: 0, ok: true, prov: false })).n++;
    let conferidos = 0, quebras = 0;
    for (let i = 1; i < datas.length; i++) {
      const mov = itens.filter(l => l.d > datas[i - 1] && l.d <= datas[i]).reduce((s, l) => s + l.v, 0);
      conferidos++;
      if (Math.abs(r2(saldoDia[datas[i - 1]] + mov) - r2(saldoDia[datas[i]])) > 0.005) {
        quebras++; if (dias[datas[i]]) dias[datas[i]].ok = false;
      }
    }
    if (datas.length) {
      res.saldoFinal = r2(saldoDia[datas[datas.length - 1]]);
      const movTot = itens.filter(l => l.d > datas[0]).reduce((s, l) => s + l.v, 0);
      res.saldoInicial = r2(saldoDia[datas[0]] - itens.filter(l => l.d <= datas[0]).reduce((s, l) => s + l.v, 0));
      res.fecha = conferidos > 0 ? quebras === 0 && Math.abs(r2(saldoDia[datas[0]] + movTot) - res.saldoFinal) <= 0.005 : null;
      res.quebras = quebras;
    }
    res.dias = dias;
    return res;
  }

  /* ---------- Cielo (recebíveis, detalhe de pagamentos) ---------- */
  function linhaCielo(a) {
    for (let r = 0; r < Math.min(30, a.length); r++)
      if (txt(a[r][0]) === 'Data de pagamento' && a[r].some(c => txt(c) === 'Valor líquido')) return r;
    return -1;
  }

  function lerCielo(a, hr) {
    const res = vazio('cielo', 'Cielo');
    const cD = a[hr].findIndex(c => txt(c) === 'Data de pagamento');
    const cV = a[hr].findIndex(c => txt(c) === 'Valor líquido');
    const cC = a[hr].findIndex(c => txt(c) === 'Conta');
    const contas = new Set();
    let s = 0, n = 0, de = '', ate = '';
    for (let r = hr + 1; r < a.length; r++) {
      const d = dataISO(a[r][cD]);
      if (!d) continue;
      n++; s += num(a[r][cV]);
      if (cC >= 0 && txt(a[r][cC])) contas.add(txt(a[r][cC]));
      if (!de || d < de) de = d;
      if (d > ate) ate = d;
    }
    res.linhas = n; res.soma = r2(s); res.de = de; res.ate = ate;
    res.conta = contas.size === 1 ? [...contas][0] : contas.size ? contas.size + ' contas' : '';
    return res;
  }

  /* ---------- relatórios do Jacsys (cabeçalho na primeira linha) ---------- */
  function lerTabela(a, tipo, nome, colData, colValor, colCD) {
    const res = vazio(tipo, nome);
    const h = a[0].map(txt), cD = h.indexOf(colData), cV = h.indexOf(colValor), cX = colCD ? h.indexOf(colCD) : -1;
    let s = 0, n = 0, de = '', ate = '', ent = 0, sai = 0;
    for (let r = 1; r < a.length; r++) {
      const d = dataISO(a[r][cD]);
      if (!d) continue;
      const v = num(a[r][cV]);
      n++; s += v;
      if (cX >= 0) { if (txt(a[r][cX]) === 'D') sai -= v; else ent += v; }
      if (!de || d < de) de = d;
      if (d > ate) ate = d;
    }
    res.linhas = n; res.soma = r2(s); res.de = de; res.ate = ate;
    if (cX >= 0) { res.entradas = r2(ent); res.saidas = r2(sai); }
    return res;
  }

  /* ---------- extrato em OFX ---------- */
  const BANCOS = { '001': 'Banco do Brasil', '033': 'Santander', '104': 'Caixa', '237': 'Bradesco', '341': 'Itaú', '422': 'Safra', '748': 'Sicredi', '756': 'Sicoob', '077': 'Inter' };
  function lerOFX(t) {
    const tag = (bloco, nome) => { const m = bloco.match(new RegExp('<' + nome + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
    const banco = BANCOS[tag(t, 'BANKID').replace(/^0+(?=\d{3}$)/, '').padStart(3, '0')] || '';
    const res = vazio('extrato', banco ? 'Extrato ' + banco : 'Extrato OFX');
    const contas = new Set((t.match(/<ACCTID>[^<\r\n]*/gi) || []).map(x => x.slice(8).trim()).filter(Boolean));
    res.conta = contas.size === 1 ? [...contas][0] : contas.size ? contas.size + ' contas' : '';
    const itens = [];
    for (const m of t.matchAll(/<STMTTRN>([\s\S]*?)(?=<STMTTRN>|<\/BANKTRANLIST>|<\/STMTTRN>\s*<\/|$)/gi)) {
      const d = dataISO(tag(m[1], 'DTPOSTED')), v = num(tag(m[1], 'TRNAMT'));
      if (d && v !== 0) itens.push({ d, v });
    }
    res.linhas = itens.length;
    if (!itens.length) { res.obs = 'Sem lançamentos'; return res; }
    itens.sort((p, q) => (p.d < q.d ? -1 : p.d > q.d ? 1 : 0));
    res.de = itens[0].d; res.ate = itens[itens.length - 1].d;
    res.soma = r2(itens.reduce((s, l) => s + l.v, 0));
    res.entradas = r2(itens.filter(l => l.v > 0).reduce((s, l) => s + l.v, 0));
    res.saidas = r2(itens.filter(l => l.v < 0).reduce((s, l) => s + l.v, 0));
    const led = t.match(/<LEDGERBAL>([\s\S]*?)(<\/LEDGERBAL>|<AVAILBAL>|$)/i);
    if (led && contas.size === 1 && tag(led[1], 'BALAMT') !== '') {
      res.saldoFinal = r2(num(tag(led[1], 'BALAMT')));
      res.saldoInicial = r2(res.saldoFinal - res.soma);
    }
    // o OFX traz só o saldo final: não há saldo linha a linha para conferir
    res.dias = {};
    for (const l of itens) (res.dias[l.d] || (res.dias[l.d] = { n: 0, ok: true, prov: false, sc: true })).n++;
    return res;
  }

  /* ---------- ordem de reconhecimento (a mesma da planilha) ---------- */
  function reconhecer(a) {
    if (!a || !a.length) return Object.assign(vazio('desconhecido', 'Não reconhecido'), { obs: 'Arquivo vazio' });
    let hr = linhaSafra(a);
    if (hr >= 0) return lerSafra(a, hr);
    hr = linhaBradesco(a);
    if (hr >= 0) return lerBradesco(a, hr);
    hr = linhaCielo(a);
    if (hr >= 0) return lerCielo(a, hr);
    const h = new Set(a[0].map(txt));
    if (h.has('Dt.Baixa') && h.has('Plano de Contas')) return lerTabela(a, 'liquidadas', 'Contas liquidadas', 'Pagamento', 'Total', 'C/D');
    if (h.has('Vencto') && h.has('NumDoc')) return lerTabela(a, 'pagar', 'Contas a pagar', 'Vencto', '$Total');
    if (h.has('Nome/Razão Social') && h.has('Vencimento') && h.has('Total')) return lerTabela(a, 'receber', 'Contas a receber', 'Vencimento', 'Total');
    if (h.has('NSU') && h.has('$Total')) return lerTabela(a, 'cartoes', 'Cartões a receber', 'Vencimento', '$Total');
    return vazio('desconhecido', 'Não reconhecido');
  }

  function ler(XLSX, u8) {
    let a;
    try {
      const t = texto(u8);
      if (t !== null && /<OFX>|OFXHEADER/i.test(t.slice(0, 5000))) return lerOFX(t);
      a = abrir(XLSX, u8);
    }
    catch (e) { return Object.assign(vazio('desconhecido', 'Não reconhecido'), { obs: 'Não foi possível abrir' }); }
    return reconhecer(a);
  }

  return { ler, reconhecer, abrir, num, dataISO, linhasDeTexto };
});
