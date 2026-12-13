/* Painel: gráfico "Saldo dia a dia" e os quadros de caixa e de títulos, com os mesmos números da tela Fluxo de caixa
   (Fluxo.montar sobre a conciliação do Motor): do 1º dia do mês até hoje = extrato; de amanhã a hoje + 90 = títulos. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const COR = { 'FCO': '#213A2E', 'FCI': '#A8662B', 'FCF': '#8FA08E' };
  const mi = v => { const a = Math.abs(v); return (v < 0 ? '−' : '') + 'R$ ' + (a >= 1e6 ? (a / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' mi' : a >= 1e3 ? Math.round(a / 1e3).toLocaleString('pt-BR') + ' mil' : a.toLocaleString('pt-BR', { maximumFractionDigits: 0 })); };
  const exato = v => (v < 0 ? '−' : '') + 'R$ ' + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dm = s => s.slice(8, 10) + '/' + s.slice(5, 7);
  const dma = s => dm(s) + '/' + s.slice(0, 4);
  let vez = 0;

  // de qual fluxo (FCO/FCI/FCF) é cada fluxo do plano: pela sigla no nome
  const sigla = f => (/\((FC[OIF])\)/.exec(f) || [])[1] || '';

  async function desenhar() {
    const minha = ++vez, svg = $('curva');
    if (!svg || !window.Conciliar || !window.Fluxo) return;
    $('curvaLendo').textContent = 'Lendo a base';
    let ent, R;
    try { ({ ent, R } = await Conciliar.dados()); } catch (e) { $('curvaLendo').textContent = e.message; return; }
    if (minha !== vez) return;
    $('curvaLendo').textContent = '';
    const O = Fluxo.montar(ent, R, '');
    if (O.vazio) return;
    quadros(ent, R, O);
    grafico(svg, O);
  }

  function quadros(ent, R, O) {
    const hoje = O.dia, fim90 = O.dias[O.dias.length - 1].d;
    const proj = O.dias.filter(c => !c.real);
    const vira = proj.find(c => c.fim < 0);
    const menor = proj.reduce((m, c) => (c.fim < m.fim ? c : m), proj[0] || { fim: 0 });
    $('kVira').textContent = vira ? dma(vira.d) : 'não vira em 90 dias';
    $('kVira').title = vira ? 'Primeiro dia em que o saldo projetado fica negativo: ' + exato(vira.fim) : '';
    $('kFalta').textContent = menor && menor.fim < 0 ? mi(-menor.fim) : 'nada';
    $('kFalta').title = menor && menor.fim < 0 ? 'Menor saldo projetado em 90 dias: ' + exato(menor.fim) + ' em ' + dma(menor.d) : '';
    // títulos que ainda contam, de amanhã até hoje + 90 (os mesmos do projetado)
    const cartao = (O.linhas.find(l => String(l[0]) === '1.01') || [])[1];
    let rec = 0, pag = 0, car = 0, vRec = 0, vPag = 0, nvR = 0, nvP = 0;
    ent.tit.forEach((t, k) => {
      const r = R.tit[k], v = +t.v;
      if (r.proj === 1 && r.dia > hoje && r.dia <= fim90) {
        if (t.mov === 'Saída') pag += v; else if (r.lin === cartao) car += v; else rec += v;
      }
      if (r.sit === 'Título sem banco' && r.dia <= hoje) { if (t.mov === 'Saída') { vPag += v; nvP++; } else { vRec += v; nvR++; } }
    });
    $('kReceber').textContent = mi(rec); $('kReceber').title = 'Títulos a receber (sem cartões) de ' + dm(O.dias.find(c => !c.real)?.d || hoje) + ' a ' + dma(fim90) + ': ' + exato(rec);
    $('kPagar').textContent = mi(pag); $('kPagar').title = 'Títulos a pagar até ' + dma(fim90) + ': ' + exato(pag);
    $('kCartoes').textContent = mi(car); $('kCartoes').title = 'Cartões a receber até ' + dma(fim90) + ': ' + exato(car);
    $('kVencido').textContent = mi(vRec) + ' rec. · ' + mi(vPag) + ' pag.';
    $('kVencido').title = 'Títulos que venceram até ' + dma(hoje) + ' e não apareceram no banco: ' + nvR + ' a receber (' + exato(vRec) + ') e ' + nvP + ' a pagar (' + exato(vPag) + ')';
    $('kPrazo').textContent = 'até ' + dma(fim90);
  }

  function el(tag, at, pai, txt) { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (txt != null) e.textContent = txt; if (pai) pai.appendChild(e); return e; }

  function grafico(svg, O) {
    const W = 760, H = 250, X0 = 64, X1 = 748, Y0 = 16, Y1 = 214;
    const dias = O.dias, n = dias.length, passo = (X1 - X0) / n;
    const fl = O.fluxos.filter(f => sigla(f));
    // barras: cada fluxo empilhado a partir do zero (entradas para cima, saídas para baixo)
    const pil = dias.map(c => { let p = 0, q = 0; return fl.map(f => { const v = c.flx[f] || 0; const r = v >= 0 ? [p, p += v] : [q, q += v]; return { f, v, a: r[0], b: r[1] }; }); });
    let lo = 0, hi = 0;
    dias.forEach((c, i) => { lo = Math.min(lo, c.fim, ...pil[i].map(x => x.b)); hi = Math.max(hi, c.fim, ...pil[i].map(x => x.b)); });
    const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    const y = v => Y1 - (v - lo) / (hi - lo) * (Y1 - Y0);
    const x = i => X0 + i * passo;
    svg.textContent = '';
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    const iHoje = dias.findIndex(c => !c.real), nReal = iHoje < 0 ? n : iHoje;
    el('rect', { x: X0, y: Y0, width: nReal * passo, height: Y1 - Y0, fill: 'rgba(79,110,92,.08)' }, svg);
    // grade: 4 valores redondos
    const passoV = (() => { const r = (hi - lo) / 4, p = Math.pow(10, Math.floor(Math.log10(r))); return [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= r); })();
    for (let v = Math.ceil(lo / passoV) * passoV; v <= hi; v += passoV) {
      if (Math.abs(v) < passoV / 2) continue;
      el('line', { x1: X0, y1: y(v), x2: X1, y2: y(v), stroke: 'rgba(20,34,25,.08)' }, svg);
      el('text', { x: X0 - 6, y: y(v) + 4, 'text-anchor': 'end' }, svg, mi(v).replace('R$ ', ''));
    }
    el('line', { x1: X0, y1: Y0, x2: X0, y2: Y1, stroke: 'rgba(20,34,25,.35)' }, svg);
    el('line', { x1: X0, y1: Y1, x2: X1, y2: Y1, stroke: 'rgba(20,34,25,.35)' }, svg);
    // barras
    const bw = Math.max(1, passo * 0.68);
    dias.forEach((c, i) => {
      const g = el('g', {}, svg);
      for (const s of pil[i]) if (Math.abs(s.v) >= 0.5) el('rect', { x: x(i) + (passo - bw) / 2, y: Math.min(y(s.a), y(s.b)), width: bw, height: Math.max(0.5, Math.abs(y(s.a) - y(s.b))), fill: COR[sigla(s.f)], opacity: c.real ? 0.9 : 0.55 }, g);
      el('title', {}, g, dma(c.d) + (c.real ? ' · realizado' : ' · projetado') + '\nSaldo no fim do dia: ' + exato(c.fim) + fl.map(f => '\n' + sigla(f) + ': ' + exato(c.flx[f] || 0)).join(''));
      el('rect', { x: x(i), y: Y0, width: passo, height: Y1 - Y0, fill: 'transparent' }, g);
    });
    // zero, hoje, saldo
    el('line', { x1: X0, y1: y(0), x2: X1, y2: y(0), stroke: '#A8662B', 'stroke-dasharray': '4 5' }, svg);
    el('text', { x: X0 - 6, y: y(0) + 4, 'text-anchor': 'end' }, svg, 'zero');
    el('line', { x1: x(nReal), y1: Y0, x2: x(nReal), y2: Y1, stroke: 'rgba(20,34,25,.45)', 'stroke-dasharray': '2 4' }, svg);
    el('text', { x: x(nReal) + 5, y: Y0 + 11 }, svg, 'hoje ' + dm(O.dia));
    el('polyline', { points: dias.map((c, i) => (x(i) + passo / 2).toFixed(1) + ',' + y(c.fim).toFixed(1)).join(' '), fill: 'none', stroke: '#142219', 'stroke-width': 2, 'stroke-linejoin': 'round', 'pointer-events': 'none' }, svg);
    // meses no eixo
    dias.forEach((c, i) => { if (c.d.slice(8) === '01') { el('line', { x1: x(i), y1: Y1, x2: x(i), y2: Y1 + 4, stroke: 'rgba(20,34,25,.35)' }, svg); el('text', { x: x(i) + 3, y: Y1 + 16 }, svg, dm(c.d)); } });
    el('text', { x: X0 + nReal * passo / 2, y: H - 2, 'text-anchor': 'middle' }, svg, 'realizado');
    el('text', { x: x(nReal) + (X1 - x(nReal)) / 2, y: H - 2, 'text-anchor': 'middle' }, svg, 'projetado (títulos)');
    const ult = dias[n - 1];
    el('text', { x: X1, y: y(ult.fim) + (ult.fim < 0 ? 16 : -8), 'text-anchor': 'end', style: 'fill:#142219;font-weight:600' }, svg, mi(ult.fim));
  }

  window.PainelCurva = { desenhar };
})();
