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
  function classe(a) {
    if (!a || !a.length) return { k: '' };
    let hr = linhaSafra(a);
    if (hr >= 0) return { k: 'safra', hr };
    hr = linhaBradesco(a);
    if (hr >= 0) return { k: 'bradesco', hr };
    hr = linhaCielo(a);
    if (hr >= 0) return { k: 'cielo', hr };
    const h = new Set(a[0].map(txt));
    if (h.has('Dt.Baixa') && h.has('Plano de Contas')) return { k: 'liquidadas' };
    if (h.has('Vencto') && h.has('NumDoc')) return { k: 'pagar' };
    if (h.has('Nome/Razão Social') && h.has('Vencimento') && h.has('Total')) return { k: 'receber' };
    if (h.has('NSU') && h.has('$Total')) return { k: 'cartoes' };
    return { k: '' };
  }

  function reconhecer(a) {
    if (!a || !a.length) return Object.assign(vazio('desconhecido', 'Não reconhecido'), { obs: 'Arquivo vazio' });
    const c = classe(a);
    if (c.k === 'safra') return lerSafra(a, c.hr);
    if (c.k === 'bradesco') return lerBradesco(a, c.hr);
    if (c.k === 'cielo') return lerCielo(a, c.hr);
    if (c.k === 'liquidadas') return lerTabela(a, 'liquidadas', 'Contas liquidadas', 'Pagamento', 'Total', 'C/D');
    if (c.k === 'pagar') return lerTabela(a, 'pagar', 'Contas a pagar', 'Vencto', '$Total');
    if (c.k === 'receber') return lerTabela(a, 'receber', 'Contas a receber', 'Vencimento', 'Total');
    if (c.k === 'cartoes') return lerTabela(a, 'cartoes', 'Cartões a receber', 'Vencimento', '$Total');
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

  /* =====================================================================
     Registros linha a linha: o que cada arquivo leva para a base.
     Portado da planilha v4.9 (ProcessaExtrato, SafraParaBradesco, ProcessaPagar, ProcessaReceber,
     ProcessaCartoes, ProcessaLiquidadas, ProcessaCielo), sem mudar regra.
     ctx = { nome, modificado, contas:{numero:nome}, horiz, liqIgnCob:[], liqIgnConta:[], dIni }
     ===================================================================== */
  const DIA = 86400000;
  const nDia = iso => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DIA);
  const isoDia = n => new Date(n * DIA).toISOString().slice(0, 10);
  const p2 = n => String(n).padStart(2, '0');
  const brl = v => 'R$ ' + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ddmmaa = iso => iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(2, 4);

  /* data do relatório: a que está no nome do arquivo (aaaa-mm-dd); sem ela, a data do arquivo */
  function dataBase(nome, modificado) {
    const m = String(nome || '').match(/(20\d\d)[-_](\d\d)[-_](\d\d)/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    const d = new Date(modificado || Date.now());
    return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  }

  const colunas = a => { const h = a[0].map(txt); return n => h.indexOf(n); };
  const cel = (a, r, c) => (c >= 0 ? txt(a[r][c]) : '');
  const titulo = (tipo, d, doc, nome, hist, cen, cj, cob, plano, v, cd, db) =>
    ({ tipo, d, doc, nome, hist, cen, cj, cob, plano, v, mov: cd === 'D' ? 'Saída' : 'Entrada', db });

  function regBradesco(a, hr, ctx) {
    let conta = '';
    for (let r = 0; r <= hr; r++) {
      const s = String(a[r][0] == null ? '' : a[r][0]), p = s.indexOf('Conta:');
      if (p >= 0) conta = s.slice(p + 6).trim().split(' ')[0];
    }
    const lancs = [];
    let prov = false, ultMain = '';
    for (let r = hr + 1; r < a.length; r++) {
      const x = a[r], a1 = txt(x[0]);
      if (/ltimos Lan/i.test(a1)) prov = true;
      if (/Futuros|Saldos Invest/i.test(a1)) break;
      const d = dataISO(x[0]), h = txt(x[1]);
      if (d && !h.startsWith('SALDO') && (txt(x[3]) !== '' || txt(x[4]) !== '')) {
        if (prov && d <= ultMain) continue;
        if (!prov && d > ultMain) ultMain = d;
        lancs.push({ d, h, doc: txt(x[2]), v: r2(num(x[3]) + num(x[4])), sd: r2(num(x[5])), prov, lin: r + 1 });
      }
    }
    return { classe: 'extrato', banco: 'Bradesco', conta, lancs };
  }

  function regSafra(a, hr) {
    const col = {};
    a[hr].forEach((v, c) => {
      const s = txt(v);
      if (s === 'Data') col.d = c;
      else if (s.startsWith('Situa')) col.s = c;
      else if (s.startsWith('Tipo')) col.t = c;
      else if (s === 'Lançamento') col.l = c;
      else if (s === 'Complemento') col.c = c;
      else if (/Documento/i.test(s)) col.n = c;
      else if (s === 'Valor') col.v = c;
      else if (s === 'Saldo') col.sd = c;
    });
    if (col.d == null || col.v == null || col.l == null) return { classe: 'extrato', banco: 'Safra', conta: '', lancs: [], erro: 'Colunas não encontradas' };
    let conta = '', yF = 0, mF = 0;
    for (let r = 0; r <= hr; r++) for (const c of a[r]) {
      const s = String(c == null ? '' : c);
      let m = s.match(/Conta\s*0*([0-9]+-[0-9])/i);
      if (!conta && m) conta = m[1];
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
      const d = (mm > mF ? yF - 1 : yF) + '-' + p2(mm) + '-' + p2(dd);
      if (col.t != null && txt(x[col.t]).toLowerCase() === 'saldo') { if (col.sd != null) saldoDia[d] = num(x[col.sd]); continue; }
      const val = num(x[col.v]);
      if (val === 0) continue;
      itens.push({ d, h: (String(x[col.l] == null ? '' : x[col.l]) + (col.c != null ? ' ' + String(x[col.c] == null ? '' : x[col.c]) : '')).trim(),
                   doc: col.n != null ? txt(x[col.n]) : '', v: r2(val) });
    }
    itens.reverse();                                   // o Safra lista do mais novo para o mais antigo
    itens.sort((p, q) => (p.d < q.d ? -1 : p.d > q.d ? 1 : 0));
    if (!itens.length) return { classe: 'extrato', banco: 'Safra', conta, lancs: [] };
    const d0 = itens[0].d, soma0 = itens.filter(l => l.d === d0).reduce((s, l) => s + l.v, 0);
    const semSaldo = !(d0 in saldoDia);
    let sd = semSaldo ? 0 : saldoDia[d0] - soma0;
    const lancs = itens.map((l, i) => { sd = r2(sd + l.v); return { d: l.d, h: l.h, doc: l.doc, v: l.v, sd, prov: false, lin: i + 4 }; });
    return { classe: 'extrato', banco: 'Safra', conta, lancs, obs: semSaldo ? 'Sem saldo do primeiro dia' : '' };
  }

  function regOFX(t) {
    const tag = (bloco, nome) => { const m = bloco.match(new RegExp('<' + nome + '>([^<\\r\\n]*)', 'i')); return m ? m[1].trim() : ''; };
    const contas = new Set((t.match(/<ACCTID>[^<\r\n]*/gi) || []).map(x => x.slice(8).trim()).filter(Boolean));
    const itens = [];
    for (const m of t.matchAll(/<STMTTRN>([\s\S]*?)(?=<STMTTRN>|<\/BANKTRANLIST>|<\/STMTTRN>\s*<\/|$)/gi)) {
      const d = dataISO(tag(m[1], 'DTPOSTED')), v = num(tag(m[1], 'TRNAMT'));
      if (d && v !== 0) itens.push({ d, h: tag(m[1], 'MEMO') || tag(m[1], 'NAME'), doc: tag(m[1], 'CHECKNUM') || tag(m[1], 'FITID'), v: r2(v) });
    }
    itens.sort((p, q) => (p.d < q.d ? -1 : p.d > q.d ? 1 : 0));
    const res = { classe: 'extrato', banco: 'OFX', conta: contas.size === 1 ? [...contas][0] : '', lancs: [] };
    const led = t.match(/<LEDGERBAL>([\s\S]*?)(<\/LEDGERBAL>|<AVAILBAL>|$)/i);
    if (contas.size !== 1) { res.erro = 'Mais de uma conta no arquivo'; return res; }
    if (!led || tag(led[1], 'BALAMT') === '') { res.erro = 'Arquivo sem saldo'; return res; }
    let sd = r2(num(tag(led[1], 'BALAMT')) - itens.reduce((s, l) => s + l.v, 0));   // o OFX só traz o saldo final
    res.lancs = itens.map((l, i) => { sd = r2(sd + l.v); return { d: l.d, h: l.h, doc: l.doc, v: l.v, sd, prov: false, lin: i + 1 }; });
    return res;
  }

  function regPagar(a, ctx) {
    const c = colunas(a), cV = c('Vencto'), cD = c('NumDoc'), cF = c('Fantasia'), cH = c('Historico'), cC = c('Centro'), cCo = c('Conta'),
      cCb = c('Cob'), cT = c('$Total'), cPl = c('Plano'), cMv = c('Mov');
    const db = dataBase(ctx.nome, ctx.modificado), lim = ctx.horiz > 0 ? isoDia(nDia(db) + ctx.horiz) : '';
    const tit = []; let pl = '', nH = 0;
    for (let r = 1; r < a.length; r++) {
      const a1 = String(a[r][0] == null ? '' : a[r][0]);
      if (a1.slice(0, 6) === 'Plano:') pl = a1.slice(6).trim();
      if (cPl >= 0) pl = cel(a, r, cPl);
      let d = dataISO(a[r][cV]);
      if (lim && d > lim) { nH++; d = ''; }
      const v = num(a[r][cT]);
      if (d && v !== 0) tit.push(titulo('A pagar', d, cel(a, r, cD), cel(a, r, cF), cel(a, r, cH), cel(a, r, cC), cel(a, r, cCo), cel(a, r, cCb), pl, r2(v),
        cel(a, r, cMv).toUpperCase() === 'REC' ? 'C' : 'D', db));
    }
    return { classe: 'foto', nome: 'Contas a pagar', passos: [{ tipo: 'A pagar', corte: '' }], db, titulos: tit, foraHorizonte: nH };
  }

  function regReceber(a, ctx) {
    const c = colunas(a), cN = c('Nome/Razão Social'), cV = c('Vencimento'), cD = c('Documento'), cH = c('Histórico'), cCo = c('Conta'), cCb = c('Cob.'), cT = c('Total');
    const db = dataBase(ctx.nome, ctx.modificado), lim = ctx.horiz > 0 ? isoDia(nDia(db) + ctx.horiz) : '';
    const tit = []; let nH = 0;
    for (let r = 1; r < a.length; r++) {
      let d = dataISO(a[r][cV]);
      if (lim && d > lim) { nH++; d = ''; }
      const v = num(a[r][cT]);
      if (d && v !== 0) tit.push(titulo('A receber - boletos', d, cel(a, r, cD), cel(a, r, cN), cel(a, r, cH), '', cel(a, r, cCo), cel(a, r, cCb), '', r2(v), 'C', db));
    }
    return { classe: 'foto', nome: 'Contas a receber', passos: [{ tipo: 'A receber - boletos', corte: '' }], db, titulos: tit, foraHorizonte: nH };
  }

  function regCartoes(a, ctx) {
    const c = colunas(a), cV = c('Vencimento'), cD = c('Documento'), cCl = c('Cliente/Fornecedor'), cCo = c('Conta'), cCb = c('Cob'), cT = c('$Total'),
      cL = c('Loja'), cCD = c('C/D'), cNsu = c('NSU'), cSt = c('Status'), cCp = c('Comp.');
    const db = dataBase(ctx.nome, ctx.modificado), lim = ctx.horiz > 0 ? isoDia(nDia(db) + ctx.horiz) : '';
    const tit = []; let nL = 0, nH = 0, dMinC = '';
    for (let r = 1; r < a.length; r++) {
      let d = dataISO(a[r][cV]);
      const st = cel(a, r, cSt).toUpperCase();
      // cartão já recebido (Status L) entra pela data de compensação, que é quando o crédito cai no banco
      if (cSt >= 0 && cCp >= 0 && st === 'L') { const dC = dataISO(a[r][cCp]); if (dC) { d = dC; nL++; } }
      if (lim && d > lim) { nH++; d = ''; }
      const v = num(a[r][cT]);
      if (d && v !== 0 && (cCD < 0 || String(a[r][cCD] == null ? '' : a[r][cCD]) === 'C')) {
        if (!dMinC || d < dMinC) dMinC = d;
        const cob = cel(a, r, cCb), nsu = cNsu >= 0 ? ' NSU ' + cel(a, r, cNsu) : '';
        // cartão vencido que o Jacsys ainda dá como pendente não entra no lote do dia: fica à parte, para conferir
        if (cSt >= 0 && st === 'P' && d < db)
          tit.push(titulo('A receber - cartões vencidos', d, cel(a, r, cD), cel(a, r, cCl), 'Cartão ' + cob + ' vencido e pendente no Jacsys' + nsu, cel(a, r, cL), cel(a, r, cCo), cob, '', r2(v), 'C', db));
        else
          tit.push(titulo('A receber - cartões', d, cel(a, r, cD), cel(a, r, cCl), 'Cartão ' + cob + nsu, cel(a, r, cL), cel(a, r, cCo), cob, '', r2(v), 'C', db));
      }
    }
    if (nL === 0) dMinC = '';
    return { classe: 'foto', nome: 'Cartões a receber', db, titulos: tit, foraHorizonte: nH, recebidos: nL,
      passos: [{ tipo: 'A receber - cartões vencidos', corte: dMinC || db, soRetira: true }, { tipo: 'A receber - cartões', corte: dMinC }] };
  }

  function regCielo(a, hr, ctx) {
    const h = a[hr].map(txt), cDP = h.indexOf('Data de pagamento'), cTp = h.indexOf('Tipo de lançamento'), cLq = h.indexOf('Valor líquido'),
      cCt = h.indexOf('Conta'), cTx = h.indexOf('Taxa/tarifa');
    if (cDP < 0 || cLq < 0 || cCt < 0) return { classe: 'foto', nome: 'Cielo', titulos: [], passos: [], erro: 'Colunas não encontradas' };
    const dias = new Map(); let nG = 0, nF = 0;
    for (let r = hr + 1; r < a.length; r++) {
      const d = dataISO(a[r][cDP]);
      if (!d) continue;
      const tp = String(a[r][Math.max(cTp, 0)] == null ? '' : a[r][Math.max(cTp, 0)]), ct = txt(a[r][cCt]), lq = num(a[r][cLq]);
      if (/garantia/i.test(tp) && lq > 0) nG++;                  // crédito do gravame vai para a conta garantida: fica de fora
      else if (!(ct in ctx.contas)) nF++;
      else {
        const k = ctx.contas[ct] + '|' + d, x = dias.get(k) || { conta: ctx.contas[ct], d, v: 0, n: 0, tx: 0 };
        x.v += lq; x.n++; if (cTx >= 0) x.tx += num(a[r][cTx]);
        dias.set(k, x);
      }
    }
    const db = dataBase(ctx.nome, ctx.modificado); let dMin = '';
    const tit = [];
    for (const x of dias.values()) {
      const taxa = (-x.tx).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      tit.push(titulo('Cielo', x.d, 'CIELO ' + ddmmaa(x.d), 'Cielo', 'Pagamento Cielo do dia na ' + x.conta + ' (' + x.n + ' lançamentos; taxa R$ ' + taxa + ')', '', '', 'CIELO', '', r2(x.v), 'C', db));
      if (!dMin || x.d < dMin) dMin = x.d;
    }
    return { classe: 'foto', nome: 'Cielo', db, titulos: tit, passos: tit.length ? [{ tipo: 'Cielo', corte: dMin }] : [], gravame: nG, foraCadastro: nF,
      erro: tit.length ? '' : 'Sem pagamentos em contas cadastradas' };
  }

  function regLiquidadas(a, ctx) {
    const c = colunas(a), cB = c('Dt.Baixa'), cD = c('Documento'), cN = c('Nome/Razão Social'), cH = c('Histórico'), cCo = c('Conta'), cCb = c('Cob'),
      cCD = c('C/D'), cT = c('Total'), cP = c('Plano de Contas'), cPg = c('Pagamento'), cRq = c('Requisição'), cEm = c('Emissão'), cMv = c('Mov');
    const db = dataBase(ctx.nome, ctx.modificado);
    const ignCob = new Set((ctx.liqIgnCob || []).map(x => x.toUpperCase())), ignConta = new Set((ctx.liqIgnConta || []).map(x => x.toUpperCase()));
    const chave = (doc, nome, hist, d, v, mov) => 'Liquidado|' + doc + '|' + nome + '|' + hist + '|' + d + '|' + Math.abs(v).toFixed(2) + '|' + mov;
    // vale-troco (crédito que o cliente ganhou ao pagar a mais), por requisição e dia em que foi gerado
    const vt = new Map();
    if (cRq >= 0 && cEm >= 0 && cMv >= 0)
      for (let r = 1; r < a.length; r++)
        if (cel(a, r, cMv).toUpperCase() === 'VCC' && cel(a, r, cCD).toUpperCase() === 'D' && cel(a, r, cRq) !== '' && /Vale-Troco/i.test(cel(a, r, cH))) {
          const k = cel(a, r, cRq) + '|' + dataISO(a[r][cEm]);
          vt.set(k, (vt.get(k) || 0) + Math.abs(num(a[r][cT])));
        }
    const tit = [], retirar = new Set();
    let nIgn = 0, nVcc = 0, nAnt = 0, nCred = 0, vCred = 0;
    for (let r = 1; r < a.length; r++) {
      let d = dataISO(a[r][cB]);
      const cob = cel(a, r, cCb).toUpperCase(), conta = cel(a, r, cCo), cd = cel(a, r, cCD), total = num(a[r][cT]);
      // o banco debita ou credita na data do pagamento (o Jacsys baixa 1 a 2 dias depois); boleto cai na conta na baixa
      const dPg = cPg >= 0 ? dataISO(a[r][cPg]) : '';
      if (cPg >= 0 && cob !== 'BOL' && dPg) d = dPg;
      // caixa das lojas (cartão, dinheiro, vale) e contas ignoradas não passam pelo banco
      if (d && ((cob !== '' && ignCob.has(cob)) || (conta !== '' && ignConta.has(conta.toUpperCase())))) { nIgn++; d = ''; }
      // baixa paga ou recebida com vale do cliente não tem dinheiro no banco; se já estava na base, sai
      if (d && cMv >= 0 && cel(a, r, cMv).toUpperCase() === 'VCC') {
        nVcc++;
        retirar.add(chave(cel(a, r, cD), cel(a, r, cN), cel(a, r, cH), d, total, cd === 'D' ? 'Saída' : 'Entrada'));
        d = '';
      }
      if (d && ctx.dIni && d < ctx.dIni) { nAnt++; d = ''; }
      if (d && total !== 0) {
        const t = titulo('Liquidado', d, cel(a, r, cD), cel(a, r, cN), cel(a, r, cH), '', conta, cob, cel(a, r, cP), r2(Math.abs(total)), cd, db);
        t.chave = chave(t.doc, t.nome, t.hist, t.d, t.v, t.mov);
        // o banco recebeu o título + o vale-troco gerado na mesma requisição e no mesmo dia
        if (vt.size && cd.toUpperCase() === 'C' && cel(a, r, cRq) !== '') {
          const k = cel(a, r, cRq) + '|' + (dPg || d), x = vt.get(k);
          if (x > 0) { t.v = r2(t.v + x); t.hist += ' + crédito do cliente ' + brl(x); nCred++; vCred += x; vt.set(k, 0); }
        }
        tit.push(t);
      }
    }
    return { classe: 'liquidadas', nome: 'Contas liquidadas', db, titulos: tit, retirar, ignoradas: nIgn, comVale: nVcc, anteriores: nAnt, comCredito: nCred, credito: r2(vCred) };
  }

  function registros(XLSX, u8, ctx) {
    let a;
    try {
      const t = texto(u8);
      if (t !== null && /<OFX>|OFXHEADER/i.test(t.slice(0, 5000))) return regOFX(t);
      a = abrir(XLSX, u8);
    } catch (e) { return { classe: '', erro: 'Não foi possível abrir' }; }
    const c = classe(a);
    if (c.k === 'safra') return regSafra(a, c.hr);
    if (c.k === 'bradesco') return regBradesco(a, c.hr, ctx);
    if (c.k === 'cielo') return regCielo(a, c.hr, ctx);
    if (c.k === 'liquidadas') return regLiquidadas(a, ctx);
    if (c.k === 'pagar') return regPagar(a, ctx);
    if (c.k === 'receber') return regReceber(a, ctx);
    if (c.k === 'cartoes') return regCartoes(a, ctx);
    return { classe: '', erro: 'Não reconhecido' };
  }

  return { ler, reconhecer, registros, abrir, num, dataISO, linhasDeTexto, dataBase };
});
