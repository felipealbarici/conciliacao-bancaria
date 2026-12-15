/* Falta importar: diz, documento por documento, o que falta na base num período, do jeito que se fala:
   "Extrato Bradesco · L002 Polvilho: falta 12/12" ou "Contas a receber: falta 08/12 a 15/12 (último importado 07/12)".
   - Extrato: cada conta cadastrada precisa ter extrato em cada dia útil até ONTEM (o de hoje só fecha amanhã).
     O dia está na base quando alguma importação gravada daquela conta vai do 1º ao último dia com lançamento cobrindo
     o dia (provisório conta como importado: é trocado sozinho quando o definitivo chega).
   - Contas liquidadas e Cielo: cada arquivo cobre um período; falta o dia útil até ontem que nenhum arquivo cobre.
   - Contas a pagar, a receber e cartões: é a foto do dia; vale a mais nova, que tem de ser a do dia (hoje, ou o último
     dia útil do período); o que venceu antes e foi pago já está nas liquidadas.
   Dia útil = segunda a sexta, menos os feriados do cadastro (Regras e cadastros). Lê a base pela função faltas_base (sql/007). */
(function () {
  'use strict';
  const A = () => window.App;
  // liquidadas e Cielo: cada arquivo cobre um período (baixas/pagamentos de/ate) e falta o dia útil que nenhum cobre.
  // a pagar, a receber e cartões: são a foto do dia; o que vale é a mais nova (o que venceu antes já está nas liquidadas)
  const PERIODO = ['Contas liquidadas', 'Cielo'];
  const FOTO = ['Contas a pagar', 'Contas a receber', 'Cartões a receber'];
  const DIA = 86400000;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const tDia = s => Date.parse(s + 'T00:00:00Z');
  const ddmm = s => s.slice(8, 10) + '/' + s.slice(5, 7);
  const hojeISO = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  function diasUteis(de, ate, feriados) {
    const out = [];
    for (let t = tDia(de); t <= tDia(ate); t += DIA) {
      const w = new Date(t).getUTCDay(), d = iso(t);
      if (w !== 0 && w !== 6 && !feriados.has(d)) out.push(d);
    }
    return out;
  }

  // dias que faltam em trechos: dias úteis seguidos viram "08/12 a 11/12"
  function trechos(faltam, uteis) {
    const pos = new Map(uteis.map((d, i) => [d, i])), out = [];
    let ini = null, ant = null;
    // trecho de 1 ou 2 dias sai dia a dia ("11/12, 14/12"); de 3 ou mais, "08/12 a 11/12"
    const fecha = () => { const n = pos.get(ant) - pos.get(ini) + 1; out.push(n === 1 ? ddmm(ini) : n === 2 ? ddmm(ini) + ', ' + ddmm(ant) : ddmm(ini) + ' a ' + ddmm(ant)); };
    for (const d of faltam) {
      if (ini !== null && pos.get(d) === pos.get(ant) + 1) { ant = d; continue; }
      if (ini !== null) fecha();
      ini = ant = d;
    }
    if (ini !== null) fecha();
    return out.join(', ');
  }

  /* de/ate = período (aaaa-mm-dd). Devolve { de, ate, ateExtrato, itens:[{doc, conta, falta, nDias, ultimo, tipo}] } */
  async function calcular(de, ate) {
    const hoje = hojeISO();
    if (ate > hoje) ate = hoje;
    const b = await A().rpc('faltas_base', { p_empresa: A().db.empresa, p_de: de, p_ate: ate });
    if (!b) throw new Error('Sem acesso');
    const feriados = new Set((b.feriados || []).map(f => (Array.isArray(f) ? f[0] : f)));
    const uteis = de <= ate ? diasUteis(de, ate, feriados) : [];
    const uteisExt = uteis.filter(d => d < hoje);
    const itens = [];

    for (const [num, nome, banco] of b.contas || []) {
      const cob = new Set();
      for (const [c, d0, d1] of b.extratos || []) if (c === num) for (const d of uteisExt) if (d >= d0 && d <= d1) cob.add(d);
      const falta = uteisExt.filter(d => !cob.has(d));
      const doc = 'Extrato ' + (banco || 'do banco');
      if (falta.length) itens.push({ tipo: 'ext', doc, conta: nome + ' · ' + num, falta: trechos(falta, uteis), nDias: falta.length });
    }
    const rel = b.relatorios || [];
    for (const tipo of PERIODO) {
      const cob = new Set();
      let ult = '';
      for (const [t, , d0, d1] of rel) if (t === tipo && d0 && d1) { if (d1 > ult) ult = d1; for (const d of uteisExt) if (d >= d0 && d <= d1) cob.add(d); }
      const falta = uteisExt.filter(d => !cob.has(d));
      if (falta.length) itens.push({ tipo: 'rel', doc: tipo, conta: '', falta: trechos(falta, uteis), nDias: falta.length, ultimo: ult || (b.ultimos || {})[tipo] || '', rot: 'até' });
    }
    const precisa = uteis[uteis.length - 1] || '';   // 15/12/2026 (Felipe): a foto tem de ser a do dia (hoje, ou o último dia útil)
    for (const tipo of FOTO) {
      const noPer = rel.filter(r => r[0] === tipo && r[1] && r[1] <= ate).map(r => r[1]).sort();
      const geral = (b.ultimos || {})[tipo] || '';
      const ult = noPer.length ? noPer[noPer.length - 1] : geral && geral <= ate ? geral : '';
      if (precisa && (!ult || ult < precisa)) itens.push({ tipo: 'rel', doc: tipo, conta: '', falta: 'o de ' + ddmm(precisa), nDias: 1, ultimo: ult });
    }
    return { de, ate, ateExtrato: uteisExt[uteisExt.length - 1] || '', itens };
  }

  function html(r) {
    const esc = A().esc;
    const per = 'De ' + ddmm(r.de) + ' a ' + ddmm(r.ate) + ', dias úteis' + (r.ate === hojeISO() ? ' até ontem (o de hoje só fecha amanhã).' : '.');
    if (!r.itens.length) return '<div class="fa-ok">Nada faltando. ' + esc(per) + '</div>';
    let h = '<p class="fa-per">' + esc(per) + '</p><table class="r-tab fa-tab"><thead><tr><th>Falta</th><th>Conta</th><th>Dias</th><th class="n">Dias úteis</th><th>Último dia importado</th></tr></thead><tbody>';
    for (const i of r.itens)
      h += '<tr class="fa-' + i.tipo + '"><td>' + esc(i.doc) + '</td><td>' + esc(i.conta || '—') + '</td><td>' + esc(i.falta) + '</td><td class="n">' + i.nDias + '</td><td>' +
        (i.tipo === 'rel' ? (i.ultimo ? ddmm(i.ultimo) + '/' + i.ultimo.slice(0, 4) : 'nunca') : '') + '</td></tr>';
    return h + '</tbody></table>';
  }

  // desenha o quadro num elemento; resumo = elemento que recebe "N documentos faltando"
  async function mostrar(el, de, ate, resumo) {
    try {
      const r = await calcular(de, ate);
      el.innerHTML = html(r);
      if (resumo) resumo.textContent = r.itens.length ? r.itens.length + (r.itens.length === 1 ? ' documento faltando' : ' documentos faltando') : 'nada faltando';
      if (resumo) resumo.classList.toggle('falta', !!r.itens.length);
      return r;
    } catch (e) { el.innerHTML = '<div class="vazio">' + A().esc(e.message) + '</div>'; return null; }
  }

  window.Faltas = { calcular, mostrar, hojeISO };
})();
