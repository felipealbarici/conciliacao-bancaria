/* Motor do Conciliar — porte da v4.9 (Concilia, ParesTransferencia, MontaGaps), sem mudar regra.
   Casar = título do Jacsys com o lançamento do extrato no mesmo dia (vencimento ou baixa em fim de semana ou feriado:
   próximo dia útil), mesma conta e mesmo valor. Ordem dos passos:
     0) o que foi decidido à mão (casado, diferença aceita, classificado, separado)
     1) um título com um lançamento: mesmo dia, mesmo movimento, mesmo valor (cartão só com cartão)
     2) lote: cartões e boletos que o banco credita somados no dia
     3) mesmo dia, valor diferente dentro da tolerância e com o mesmo nome no histórico
     3b) saída e entrada do mesmo valor entre contas da empresa, até 1 dia de diferença = transferência
     4) sem título: aprendido, regra ou pendente
   Os números (data, valor, conta, histórico) nunca mudam aqui: o motor só devolve situação, título e linha do caixa.

   conciliar({ lan, tit, plano, decisoes })
     lan[i] = { id, conta, d:'aaaa-mm-dd', h, doc, v, saldo }                       (na ordem da base)
     tit[t] = { id, tipo, d, doc, nome, hist, cj, cob, plano, v, mov:'Entrada'|'Saída' }
     plano  = { linhas:[[ordem,nome,fluxo]], contas:[[numero,nome,centro]], contaJ:[[codJacsys,contaBanco]],
                depara:[[prefixo,linha,o que é]], feriados:[['aaaa-mm-dd',nome]], tol:{ pct, min, lote, cent, dias },
                regras:[[padrao, vale, conta, linha, centro, sozinho('Sim'|'Não'), para]],
                aprendido:[[chave, mov, conta, linha, centro, em, quem]] }
     decisoes = Map(lan.id -> { dec, tid, lmao, cmao, por, em, obs })
   devolve { lan:[{ sit, grp, tid, nota, dif, lin, flx, cen, regra }], tit:[{ sit, grp, dia, lin, proj, ach, dif, ldia }], resumo } */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Motor = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BASE = Date.UTC(1899, 11, 30);
  const serial = iso => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - BASE) / 86400000);
  const isoDe = n => new Date(BASE + n * 86400000).toISOString().slice(0, 10);
  const diaSemana = n => new Date(BASE + n * 86400000).getUTCDay(); // 0 = domingo
  const f2 = v => (Math.round(Math.abs(v) * 100) / 100 * Math.sign(v || 0)).toFixed(2);
  const brl = v => 'R$ ' + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ddmm = n => { const s = isoDe(n); return s.slice(8, 10) + '/' + s.slice(5, 7); };

  const SEM_ACENTO = [/[ÁÀÂÃÄ]/g, 'A', /[ÉÈÊË]/g, 'E', /[ÍÌÎÏ]/g, 'I', /[ÓÒÔÕÖ]/g, 'O', /[ÚÙÛÜ]/g, 'U', /Ç/g, 'C',
    /[áàâãä]/g, 'a', /[éèêë]/g, 'e', /[íìîï]/g, 'i', /[óòôõö]/g, 'o', /[úùûü]/g, 'u', /ç/g, 'c'];
  function semAcento(s) { for (let k = 0; k < SEM_ACENTO.length; k += 2) s = s.replace(SEM_ACENTO[k], SEM_ACENTO[k + 1]); return s; }
  function limpa(s) { return semAcento(String(s || '')).toUpperCase().replace(/[.,\-\/():*&]/g, ' ').replace(/ {2,}/g, ' '); }
  function normH(h) { return String(h || '').replace(/[0-9]+/g, ' ').toUpperCase().replace(/ {2,}/g, ' ').trim().slice(0, 60); }

  const FRACAS = new Set(('LTDA EIRELI COMERCIO SERVICOS SERVICO PECAS AUTOPECAS AUTO AUTOMOTIVAS AUTOMOTIVA AUTOMOTIVO MECANICA SCARIO BANCO BRADESCO PAGTO PAGAMENTO ' +
    'COBRANCA RECEBIDO ENVIADO DINAMIC CODE TRANSF TRANSFERENCIA DISTRIBUIDORA INDUSTRIA BRASIL LOGISTICA TRANSPORTES NACIONAL CENTRO MOTOS VEICULOS').split(' '));
  const PRIMEIROS = new Set(('JOSE JOAO ANTONIO FRANCISCO CARLOS PAULO PEDRO LUCAS LUIZ LUIS MARCOS GABRIEL RAFAEL DANIEL MARCELO BRUNO EDUARDO FELIPE RODRIGO MANOEL MANUEL ' +
    'MARIA FRANCISCA ANTONIA ADRIANA JULIANA MARCIA FERNANDA PATRICIA ALINE SANDRA CAMILA AMANDA BRUNA JESSICA LETICIA JULIA LUCIANA VANESSA MARIANA ' +
    'GABRIELA VERA ROSA EDSON FABIO ANDRE ALEX ALEXANDRE ROBERTO RICARDO SERGIO JORGE MARCIO CLAUDIO CESAR LEANDRO DIEGO THIAGO TIAGO GUSTAVO MATHEUS ' +
    'MATEUS VINICIUS LEONARDO GUILHERME RENATO RAIMUNDO SEBASTIAO WILSON GERALDO JEFFERSON EDUARDA HELENA LUCIA RITA SILVIA SONIA DENISE').split(' '));
  const COMUNS = new Set(('SILVA SANTOS SOUZA SOUSA OLIVEIRA PEREIRA LIMA COSTA RODRIGUES ALVES NASCIMENTO FERREIRA GOMES MARTINS ARAUJO RIBEIRO CARVALHO ALMEIDA LOPES SOARES ' +
    'FERNANDES VIEIRA BARBOSA ROCHA DIAS MOREIRA NUNES MENDES CARDOSO JESUS CRUZ JUNIOR FILHO NETO SOBRINHO CAVALCANTE MONTEIRO MOURA FREITAS PINTO ' +
    'TEIXEIRA CORREIA ANDRADE BATISTA RAMOS MACHADO MELO MELLO').split(' '));

  // nome do título -> { ini (15 letras), proprias, comuns } ; null = não serve para conferir (consumidor, nome curto)
  function chaveNome(nome) {
    let s = limpa(nome);
    if (s.includes('CONSUMIDOR')) return null;
    const d = [], cm = [];
    for (const w of s.split(' ')) {
      if (w.length < 4 || /[0-9]/.test(w)) continue;
      if (FRACAS.has(w) || PRIMEIROS.has(w)) continue;
      if (COMUNS.has(w)) cm.push(w); else d.push(w);
    }
    s = s.trim();
    if (s.length > 15) s = s.slice(0, 15);
    if (!d.length && !cm.length && s.length < 8) return null;
    return { ini: s, proprias: d, comuns: cm };
  }

  const RE_TRANSF = /(TRANSF|TED|DOC |PIX|ENTRE CONTAS|MESMA TIT|SCARIO|CAMBIO|APLIC|RESG|CDB|INVEST)/i;
  const RE_CARTAO = /^\s*(CIELO|VENDA CARTAO|COMPRA CARTAO|CARTAO DE (CREDITO|DEBITO)|REDECARD|REDE |STONE|GETNET|PAGSEGURO|SODEXO|ALELO|TICKET|VR BENEF)/i;
  const ehCartaoTit = tipo => tipo.slice(0, 19) === 'A receber - cartões';

  function loteCat(t) {
    switch (t.tipo) {
      case 'A receber - cartões': case 'Cielo': return 'cartões';
      case 'A receber - boletos': return String(t.cob).toUpperCase() === 'BOL' ? 'boletos' : '';
      case 'Liquidado': return String(t.cob).toUpperCase() === 'BOL' && t.mov === 'Entrada' ? 'boletos' : '';
      default: return '';
    }
  }

  function conciliar({ lan, tit, plano, decisoes }) {
    decisoes = decisoes || new Map();
    const tol = plano.tol || {};
    const tolPct = +tol.pct || 0, tolMin = +tol.min || 0, tolLote = +tol.lote || 0, tolCent = +tol.cent || 0;

    // ---- cadastros
    const linFluxo = new Map(), linOrdem = new Map(), nomeDaOrdem = new Map();
    for (const [ordem, nome, fluxo] of plano.linhas || []) { linFluxo.set(nome, fluxo); linOrdem.set(nome, ordem); if (!nomeDaOrdem.has(ordem)) nomeDaOrdem.set(ordem, nome); }
    const ordemNome = o => { let r = ''; for (const [n, ord] of linOrdem) if (ord === o) { r = n; break; } return r; };
    const centroConta = new Map((plano.contas || []).map(c => [c[1], c[2]]));
    const contaJ = new Map((plano.contaJ || []).map(c => [String(c[0]).trim(), String(c[1]).trim()]));
    const feriados = new Set((plano.feriados || []).map(f => serial(Array.isArray(f) ? f[0] : f))); // ['aaaa-mm-dd'] ou [['aaaa-mm-dd', nome]]
    const depara = (plano.depara || []).map(([p, l]) => [String(p), l]);
    const regras = (plano.regras || []).map(r => ({ re: new RegExp(r[0], 'i'), vale: r[1] || 'Entrada e saída', conta: r[2] || '', lin: r[3], cen: r[4] || '', soz: r[5], para: r[6] || '' }));
    const apr = new Map((plano.aprendido || []).map(a => [a[0] + '|' + a[1] + '|' + a[2], { lin: a[3], cen: a[4], em: a[5], quem: a[6] }]));

    const proxUtil = n => { while (diaSemana(n) === 0 || diaSemana(n) === 6 || feriados.has(n)) n++; return n; };
    const deParaLin = pl => {
      const cod = String(pl || '').slice(0, 6).trim(); let best = null;
      for (const [pre, l] of depara) if (cod.slice(0, pre.length) === pre && (!best || pre.length > best[0].length)) best = [pre, l];
      return best ? best[1] : '';
    };
    const linhaTit = t => {
      if (t.tipo === 'A receber - cartões' || t.tipo === 'A receber - cartões vencidos' || t.tipo === 'Cielo') return ordemNome('1.01');
      if (t.tipo === 'A receber - boletos') return ordemNome('1.02');
      let lin = deParaLin(t.plano);
      if (lin && String(linOrdem.get(lin)).slice(0, 3) === '1.0') {
        const c = String(t.cob).toUpperCase();
        lin = ['CCS', 'CDS', 'CTV'].includes(c) ? ordemNome('1.01') : ['PIX', 'PXT'].includes(c) ? ordemNome('1.03') : ['DIN', 'CHQ'].includes(c) ? ordemNome('1.04') : ordemNome('1.02');
      }
      if (!lin) lin = t.mov === 'Saída' ? ordemNome('1.11') : ordemNome('1.07');
      return lin;
    };

    // ---- preparação
    const nL = lan.length, nT = tit.length;
    const L = lan.map(l => {
      const v = +l.v, dec = decisoes.get(l.id) || {};
      const mov = v >= 0 ? 'Entrada' : 'Saída';
      const decTxt = dec.dec || '';
      const tidDec = (decTxt === '' || decTxt === 'Classificado à mão' || decTxt.slice(0, 9) === 'Separado ') ? '' : (dec.tid || '');
      return { l, v, dia: serial(l.d), mov, h: String(l.h || ''), hU: String(l.h || '').toUpperCase(), conta: l.conta,
        dec: decTxt, tidDec, separado: decTxt.slice(0, 9) === 'Separado ', d: dec,
        sit: '', tid: tidDec, nota: '', dif: null, lin: '', cen: '', chv: normH(l.h) + '|' + mov, rg: -1, interna: false, nomeT: '', hl: null };
    });
    let dMinE = Infinity, dMaxE = -Infinity;
    for (const x of L) {
      if (x.dia < dMinE) dMinE = x.dia; if (x.dia > dMaxE) dMaxE = x.dia;
      for (let j = 0; j < regras.length; j++) {
        const r = regras[j];
        if ((r.vale === 'Entrada e saída' || r.vale === x.mov) && (r.conta === '' || r.conta === x.conta) && r.re.test(x.hU)) { x.rg = j; break; }
      }
      if (x.rg >= 0) x.interna = linFluxo.get(regras[x.rg].lin) === 'Movimento entre contas';
    }
    const liq = new Set();
    let liqMax = 0;   // último dia com baixa nas liquidadas
    for (const t of tit) if (t.tipo === 'Liquidado') { liq.add(t.doc + '|' + t.mov + '|' + f2(+t.v)); const n = serial(t.d); if (n > liqMax) liqMax = n; }
    const tidIdx = new Map();
    const T = tit.map((t, k) => {
      // 15/12/2026 (Felipe): baixa de sábado, domingo ou feriado cai no banco no próximo dia útil, como o vencimento
      // (medido: baixas de 20/11, 28/11 e 05/12 creditadas em 23/11, 30/11 e 07/12)
      const dia = proxUtil(serial(t.d));
      const o = { t, v: +t.v, dia, mov: t.mov, sit: '', ach: '', dif: null, ldia: null, lin: linhaTit(t), proj: 1, cat: loteCat(t), nome: undefined };
      tidIdx.set(t.id, k);
      if (t.tipo !== 'Liquidado' && t.doc !== '' && liq.has(t.doc + '|' + t.mov + '|' + f2(o.v))) { o.sit = 'Baixado no Jacsys (está nas liquidadas)'; o.proj = 0; }
      // 15/12/2026 (Felipe): título em aberto que venceu antes do último dia das liquidadas e não está nelas não foi pago
      // nem recebido naquele dia: não entra no lote do dia; se não casar sozinho, fica fora da conciliação (passo final)
      o.vencido = t.tipo !== 'Liquidado' && t.tipo !== 'Cielo' && !ehCartaoTit(t.tipo) && liqMax > 0 && dia <= liqMax;
      return o;
    });
    // com o relatório da Cielo, o cartão recebido concilia pela Cielo; os cartões do Jacsys até o último dia pago pela Cielo saem
    let cieloMax = 0;
    for (const o of T) if (o.t.tipo === 'Cielo' && o.dia > cieloMax) cieloMax = o.dia;
    if (cieloMax > 0) for (const o of T) if (ehCartaoTit(o.t.tipo) && o.sit === '' && o.dia <= cieloMax) { o.sit = 'Coberto pela Cielo (conferir baixa no Jacsys)'; o.proj = 0; }

    const bloq = new Set();
    for (const x of L) if (x.dec.slice(0, 13) === 'Separado de: ') bloq.add(x.l.id + '||' + x.dec.slice(13));
    const bloqueado = (x, tid) => bloq.size > 0 && bloq.has(x.l.id + '||' + tid);
    const contaOK = (o, x) => { const cj = String(o.t.cj || '').trim(); return contaJ.has(cj) ? contaJ.get(cj) === x.conta : true; };
    const meioOK = (x, o) => (x.v > 0 && RE_CARTAO.test(x.h)) === ehCartaoTit(o.t.tipo);
    const descTit = o => o.t.tipo.toLowerCase() + ' ' + o.t.doc + ' · ' + o.t.nome;
    const casa = (x, o, sit, nota) => {
      x.sit = sit; x.tid = o.t.id;
      x.nota = descTit(o) + ' (' + (o.t.tipo === 'Liquidado' ? 'baixa' : 'vencimento') + ' ' + o.t.d.slice(8, 10) + '/' + o.t.d.slice(5, 7) + ', ' + brl(o.v) + ')' + nota;
      x.lin = o.lin; x.dif = Math.round((Math.abs(x.v) - o.v) * 100) / 100;
      o.sit = sit; o.ach = x.l.id; o.ldia = x.dia; o.dif = x.dif;
    };
    const nomeConfere = (x, o) => {
      if (x.hl === null) x.hl = ' ' + limpa(x.h) + ' ';
      if (o.nome === undefined) o.nome = chaveNome(o.t.nome);
      const n = o.nome; if (!n) return false;
      if (n.ini.length >= 8 && x.hl.includes(' ' + n.ini)) return true;
      let nD = 0, nC = 0;
      for (const w of n.proprias) if (x.hl.includes(' ' + w)) nD++;
      for (const w of n.comuns) if (x.hl.includes(' ' + w)) nC++;
      return nD >= 1 || nC >= 2;
    };

    // ---- 0) o que foi decidido à mão
    const aceito = new Set();
    for (const x of L) {
      const tid = x.tidDec;
      if (x.dec === 'Casado à mão' || x.dec === 'Diferença aceita') {
        if (tid.slice(0, 5) === 'LOTE|') aceito.add(tid);
        else if (tidIdx.has(tid)) { const o = T[tidIdx.get(tid)]; if (o.sit === '') casa(x, o, 'Conciliado à mão', x.dec === 'Diferença aceita' ? ' · diferença aceita' : ''); }
        if (x.sit === '' && tid.slice(0, 5) !== 'LOTE|') { x.sit = 'Conciliado à mão'; x.tid = tid; x.nota = 'título que não está mais na base do Jacsys (' + tid + ')'; }
      } else if (x.dec === 'Classificado à mão') {
        x.sit = 'Classificado sem título (à mão)'; x.lin = x.d.lmao || ''; x.cen = x.d.cmao || '';
      }
    }

    // ---- 1) um título com um lançamento: mesmo dia, mesmo movimento, mesmo valor
    let cad = new Map(), cont = new Map();
    for (let k = 0; k < nT; k++) {
      const o = T[k]; if (o.sit !== '' || o.cat !== '') continue;
      const key = o.dia + '|' + o.mov + '|' + f2(o.v);
      (cad.get(key) || cad.set(key, []).get(key)).push(k); cont.set(key, (cont.get(key) || 0) + 1);
    }
    for (const x of L) {
      if (x.sit !== '' || x.interna) continue;
      const key = x.dia + '|' + x.mov + '|' + f2(Math.abs(x.v));
      const lst = cad.get(key); if (!lst) continue;
      // baixa de fim de semana cai no mesmo dia útil que a de segunda: primeiro o título cuja data é a do lançamento
      // (ou aparece no histórico do banco, "... 05/12"), depois os outros
      const daData = o => serial(o.t.d) === x.dia || String(x.h).indexOf(o.t.d.slice(8, 10) + '/' + o.t.d.slice(5, 7)) >= 0;
      let feito = false;
      for (const pref of [true, false]) {
        for (const k of lst) {
          const o = T[k];
          if (o.sit === '' && (!pref || daData(o)) && contaOK(o, x) && meioOK(x, o) && !bloqueado(x, o.t.id)) {
            casa(x, o, 'Conciliado com título', cont.get(key) > 1 ? ' · valor repetido no dia, pareado na ordem' : ''); feito = true; break;
          }
        }
        if (feito) break;
      }
    }

    // ---- 2) lote: cartões e boletos que o banco credita somados no dia
    for (const cat of ['cartões', 'boletos']) {
      const codL = cat === 'cartões' ? '1.01' : '1.02';
      const gL = new Map(), sB = new Map(), gT = new Map(), sT = new Map();
      for (let i = nL - 1; i >= 0; i--) {
        const x = L[i];
        if (x.sit !== '' || x.mov !== 'Entrada' || x.rg < 0) continue;
        if (linOrdem.get(regras[x.rg].lin) !== codL || bloqueado(x, 'LOTE|' + cat + '|' + x.dia)) continue;
        const k = String(x.dia);
        (gL.get(k) || gL.set(k, []).get(k)).push(i); sB.set(k, (sB.get(k) || 0) + x.v);
      }
      for (let t = nT - 1; t >= 0; t--) {
        const o = T[t];
        if (o.sit !== '' || o.cat !== cat || o.vencido) continue;
        const k = String(o.dia); if (!gL.has(k)) continue;
        (gT.get(k) || gT.set(k, []).get(k)).push(t); sT.set(k, (sT.get(k) || 0) + o.v);
      }
      for (const [k, is] of gL) {
        const b = sB.get(k), s = sT.get(k) || 0;
        if (!(s > 0)) continue;
        const chave = 'LOTE|' + cat + '|' + k;
        const sit = aceito.has(chave) ? 'Conciliado à mão (lote)' : Math.abs(b - s) <= tolLote ? 'Conciliado com título (lote)' : 'Valor não confere (lote)';
        const ts = gT.get(k), dif = Math.round((b - s) * 100) / 100;
        const primeiro = T[ts[ts.length - 1]];
        const nota = 'lote de ' + ts.length.toLocaleString('pt-BR') + ' ' + cat + (primeiro.t.tipo === 'Cielo' ? ' da Cielo' : ' do Jacsys') + ' com crédito em ' + ddmm(+k) +
          ': banco ' + brl(b) + ' · Jacsys ' + brl(s) + (Math.abs(b - s) > 0.004 ? ' (diferença ' + (b - s).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ')' : '');
        for (const i of is) { const x = L[i]; x.sit = sit; x.tid = chave; x.nota = nota; x.dif = dif; x.lin = ordemNome(codL); }
        for (const t of ts) { const o = T[t]; o.sit = sit; o.ach = chave; o.dif = dif; o.ldia = +k; o.nota = nota; }
      }
    }

    // ---- 3) mesmo dia, valor diferente dentro da tolerância e com o mesmo nome no histórico
    cad = new Map();
    for (let k = 0; k < nT; k++) {
      const o = T[k]; if (o.sit !== '' || o.cat !== '') continue;
      const key = o.dia + '|' + o.mov;
      (cad.get(key) || cad.set(key, []).get(key)).push(k);
    }
    for (const x of L) {
      if (x.sit !== '' || x.interna) continue;
      const lst = cad.get(x.dia + '|' + x.mov); if (!lst) continue;
      let best = -1, bdif = Infinity;
      const lim = Math.max(tolMin, tolPct * Math.abs(x.v));
      for (const k of lst) {
        const o = T[k];
        if (o.sit === '' && contaOK(o, x) && meioOK(x, o) && !bloqueado(x, o.t.id)) {
          const dif = Math.abs(Math.abs(x.v) - o.v);
          if (dif < bdif && dif <= lim && nomeConfere(x, o)) { bdif = dif; best = k; }
        }
      }
      if (best >= 0) {
        const o = T[best];
        if (bdif <= tolCent + 0.0001) casa(x, o, 'Conciliado com título', ' · diferença de centavos aceita automaticamente (' + (Math.abs(x.v) - o.v).toFixed(2).replace('.', ',') + ')');
        else casa(x, o, 'Valor não confere', '');
      }
    }

    // ---- 3b) saída e entrada do mesmo valor entre contas da empresa (até 1 dia) = transferência
    const linT = ordemNome('9.01');
    if (linT) {
      const saidas = new Map();
      for (let i = 0; i < nL; i++) {
        const x = L[i];
        if (x.sit === '' && x.v < 0 && !x.separado && RE_TRANSF.test(x.h)) { const k = f2(Math.abs(x.v)); (saidas.get(k) || saidas.set(k, []).get(k)).push(i); }
      }
      for (const x of L) {
        if (x.sit !== '' || !(x.v > 0) || x.separado || !RE_TRANSF.test(x.h)) continue;
        const lst = saidas.get(f2(x.v)); if (!lst) continue;
        for (const j of lst) {
          const y = L[j];
          if (y.sit === '' && y.conta !== x.conta && Math.abs(y.dia - x.dia) <= 1) {
            x.sit = 'Classificado sem título (par de transferência)'; x.lin = linT; x.nota = 'par com a saída da ' + y.conta + ' em ' + ddmm(y.dia); x.par = y.l.id;
            y.sit = 'Classificado sem título (par de transferência)'; y.lin = linT; y.nota = 'par com a entrada na ' + x.conta + ' em ' + ddmm(x.dia); y.par = x.l.id;
            break;
          }
        }
      }
    }

    // ---- 4) sem título: aprendido, regra ou pendente
    for (const x of L) {
      if (x.sit !== '') continue;
      let k = '';
      if (apr.has(x.chv + '|' + x.conta)) k = x.chv + '|' + x.conta;
      else if (apr.has(x.chv + '|')) k = x.chv + '|';
      else if (x.rg >= 0) {
        const r = regras[x.rg];
        if (apr.has('REGRA: ' + r.para + '|' + x.mov + '|' + x.conta)) k = 'REGRA: ' + r.para + '|' + x.mov + '|' + x.conta;
        else if (apr.has('REGRA: ' + r.para + '|' + x.mov + '|')) k = 'REGRA: ' + r.para + '|' + x.mov + '|';
      }
      if (k) {
        const a = apr.get(k);
        x.sit = 'Classificado sem título (aprendido)'; x.lin = a.lin; x.cen = a.cen; x.nota = 'aprendido: ' + a.quem + ' classificou assim em ' + a.em; x.chv = k;
      } else if (x.rg >= 0) {
        const r = regras[x.rg]; x.lin = r.lin; x.cen = r.cen;
        if (r.soz === 'Sim' && !x.separado) { x.sit = 'Classificado sem título (regra)'; x.nota = 'regra ' + (x.rg + 1) + ': ' + r.para; }
        else { x.sit = 'Banco sem título'; x.nota = 'sugestão da regra ' + (x.rg + 1) + ': ' + r.para; }
      } else { x.sit = 'Banco sem título'; x.lin = 'A conciliar'; }
    }

    // ---- títulos que sobraram (dia com extrato faltando = aguardando extrato, não pendência)
    const gap = montaGaps(L, feriados);
    for (const o of T) {
      if (o.sit === '') {
        if (o.dia > dMaxE) o.sit = 'A vencer';
        else if (o.dia < dMinE) o.sit = 'Antes do período do extrato';
        else if (gap.dias.has(o.dia)) o.sit = 'Aguardando extrato do dia';
        else if (o.vencido) o.sit = 'Venceu sem baixa no Jacsys';
        else o.sit = 'Título sem banco';
      }
      const s = o.sit;
      o.grp = s.slice(0, 10) === 'Conciliado' ? 'Conciliado com título' : (s === 'Título sem banco' || s.slice(0, 17) === 'Valor não confere') ? 'Pendente'
        : s === 'A vencer' ? 'A vencer' : s === 'Aguardando extrato do dia' ? 'Aguardando extrato' : 'Fora da conciliação';
    }
    // ---- linha, fluxo, centro e grupo de cada lançamento
    for (const x of L) {
      let lin = x.lin;
      if (!lin && x.rg >= 0) lin = regras[x.rg].lin;
      if (!linFluxo.has(lin)) lin = 'A conciliar';
      let cen = x.cen;
      if (!cen && x.rg >= 0) cen = regras[x.rg].cen;
      if (!cen && centroConta.has(x.conta)) cen = centroConta.get(x.conta);
      if (!cen) cen = 'Matriz (CD e administrativo)';
      x.lin = lin; x.flx = linFluxo.get(lin); x.cen = cen; x.ordem = linOrdem.get(lin);
      x.grp = x.sit.slice(0, 10) === 'Conciliado' ? 'Conciliado com título' : x.sit.slice(0, 12) === 'Classificado' ? 'Classificado sem título' : 'Pendente';
    }

    const conta = (arr, f) => { const m = {}; for (const a of arr) { const k = f(a); m[k] = (m[k] || 0) + 1; } return m; };
    return {
      lan: L.map(x => ({ id: x.l.id, sit: x.sit, grp: x.grp, tid: x.tid, nota: x.nota, dif: x.dif, lin: x.lin, flx: x.flx, cen: x.cen, ordem: x.ordem, regra: x.rg >= 0 ? x.rg + 1 : null, par: x.par || null })),
      tit: T.map(o => ({ id: o.t.id, sit: o.sit, grp: o.grp, dia: isoDe(o.dia), lin: o.lin, proj: o.proj, ach: o.ach, dif: o.dif, ldia: o.ldia === null ? null : isoDe(o.ldia), nota: o.nota || '' })),
      gaps: gap.contas,
      resumo: { lan: conta(L, x => x.sit), tit: conta(T, o => o.sit), de: isFinite(dMinE) ? isoDe(dMinE) : '', ate: isFinite(dMaxE) ? isoDe(dMaxE) : '' }
    };
  }

  // dias em que falta extrato: o saldo de abertura não continua o fechamento do dia anterior com movimento
  function montaGaps(L, feriados) {
    const grupos = new Map();
    for (const x of L) { const k = x.conta + '|' + String(x.dia).padStart(6, '0'); (grupos.get(k) || grupos.set(k, []).get(k)).push(x); }
    const dias = new Set(), contas = {};
    const ks = [...grupos.keys()].sort();
    let conta0 = '', d0 = 0, fe0 = 0;
    for (const k of ks) {
      const cl = grupos.get(k);
      const ini = new Map(), fim = new Map();
      for (const x of cl) { const s = +x.l.saldo || 0; ini.set((s - x.v).toFixed(2), 1); fim.set(s.toFixed(2), 1); }
      let ab = null, fe = null;
      for (const c of ini.keys()) if (!fim.has(c)) ab = +c;
      for (const c of fim.keys()) if (!ini.has(c)) fe = +c;
      if (ab === null) ab = (+cl[0].l.saldo || 0) - cl[0].v;
      if (fe === null) fe = +cl[cl.length - 1].l.saldo || 0;
      const [cta, ds] = [k.slice(0, k.lastIndexOf('|')), k.slice(k.lastIndexOf('|') + 1)];
      const d = +ds;
      if (cta === conta0 && Math.abs(ab - fe0) > 1) {
        let achou = false;
        for (let dx = d0 + 1; dx <= d - 1; dx++) {
          const ws = diaSemana(dx);
          if (ws !== 0 && ws !== 6 && !feriados.has(dx)) { (contas[cta] = contas[cta] || {})[isoDe(dx)] = 'sem extrato'; dias.add(dx); achou = true; }
        }
        if (!achou) { (contas[cta] = contas[cta] || {})[isoDe(d0)] = 'extrato incompleto'; dias.add(d0); }
      }
      conta0 = cta; d0 = d; fe0 = fe;
    }
    return { dias, contas };
  }

  // para a tela sugerir só o que a regra aceitaria: nome do título no histórico do banco (mesma conferência do passo 3)
  function confereNome(h, nome) {
    const hl = ' ' + limpa(h) + ' ', n = chaveNome(nome);
    if (!n) return false;
    if (n.ini.length >= 8 && hl.includes(' ' + n.ini)) return true;
    let nD = 0, nC = 0;
    for (const w of n.proprias) if (hl.includes(' ' + w)) nD++;
    for (const w of n.comuns) if (hl.includes(' ' + w)) nC++;
    return nD >= 1 || nC >= 2;
  }
  // cartão só casa com cartão (mesma conferência do passo 1)
  const meioConfere = (h, v, tipo) => (v > 0 && RE_CARTAO.test(String(h || ''))) === ehCartaoTit(tipo);

  return { conciliar, serial, isoDe, normH, chaveNome, confereNome, meioConfere };
});
