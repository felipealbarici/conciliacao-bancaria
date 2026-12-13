/* Painel e importação. Nesta fase os arquivos são lidos no próprio navegador: nada é enviado nem gravado. */
(function () {
  'use strict';
  const EMPRESA = 'Scario';
  const $ = id => document.getElementById(id);
  const estado = { arquivos: [], vistos: new Set() };
  const PESO = { ok: 4, nb: 3, sc: 2, pr: 1 };

  const brl = v => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const mi = v => {
    const a = Math.abs(v);
    return (v < 0 ? '−' : '') + 'R$ ' + (a >= 1e6 ? (a / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' mi'
      : brl(a));
  };
  const dm = s => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '');
  const dma = s => (s ? dm(s) + '/' + s.slice(0, 4) : '—');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  $('empresa').textContent = EMPRESA;
  $('olho').textContent = EMPRESA;

  /* ---------- leitura (em segundo plano quando o navegador permite) ---------- */
  let trabalhador = null;
  function lerArquivo(u8) {
    return new Promise(resolve => {
      const direto = () => resolve(Leitores.ler(XLSX, u8));
      if (location.protocol === 'file:') return setTimeout(direto, 0);
      try {
        if (!trabalhador) trabalhador = new Worker('js/trabalhador.js');
        trabalhador.onmessage = e => resolve(e.data);
        trabalhador.onerror = () => { trabalhador = null; direto(); };
        trabalhador.postMessage(u8);
      } catch (e) { direto(); }
    });
  }

  async function receber(lista) {
    const arqs = [...lista];
    let i = 0;
    for (const f of arqs) {
      i++;
      const chave = f.name + '|' + f.size;
      if (estado.vistos.has(chave)) continue;
      $('lendo').textContent = i + ' / ' + arqs.length;
      const u8 = new Uint8Array(await f.arrayBuffer());
      const res = await lerArquivo(u8);
      estado.vistos.add(chave);
      estado.arquivos.push({ arquivo: f.name, res });
      desenhar();
    }
    $('lendo').textContent = '';
  }

  /* ---------- telas ---------- */
  function desenhar() {
    const A = estado.arquivos;
    $('btDescartar').disabled = !A.length;

    // Arquivos: o que foi identificado, por tipo
    const tipos = {};
    for (const a of A) (tipos[a.res.nome] || (tipos[a.res.nome] = { n: 0, nr: a.res.tipo === 'desconhecido' })).n++;
    $('arquivos').innerHTML = A.length
      ? Object.keys(tipos).sort((p, q) => tipos[p].nr - tipos[q].nr || p.localeCompare(q))
          .map(t => `<div class="item${tipos[t].nr ? ' nr' : ''}"><i></i><span>${esc(t)}</span><b>${tipos[t].n}</b></div>`).join('')
      : '<div class="vazio">—</div>';

    // Conferência: uma linha por arquivo
    $('conferencia').innerHTML = A.length ? A.map(a => {
      const r = a.res, nr = r.tipo === 'desconhecido';
      const saldo = r.fecha === true ? '<span class="selo ok">Fecha</span>' : r.fecha === false ? '<span class="selo nb">Não fecha</span>' : '';
      return `<div class="linha${nr ? ' nr' : ''}">
        <div class="arq" title="${esc(a.arquivo)}">${esc(a.arquivo)}</div>
        <div>${esc(r.nome)}</div>
        <div class="mono">${esc(r.conta || '')}</div>
        <div class="mono">${r.de ? dm(r.de) + ' – ' + dm(r.ate) : ''}</div>
        <div class="n">${nr ? '' : r.linhas.toLocaleString('pt-BR')}</div>
        <div class="n">${nr ? '' : brl(r.soma)}</div>
        <div>${saldo}</div></div>`;
    }).join('') : '<div class="vazio" style="margin-top:8px">—</div>';

    // Painel: só o que os extratos lidos permitem medir
    const ext = A.map(a => a.res).filter(r => r.tipo === 'extrato' && r.conta);
    const contas = {};
    for (const r of ext) {
      const c = contas[r.conta] || (contas[r.conta] = { ult: null, fecha: null, dias: {} });
      if (r.fecha === false) c.fecha = false; else if (r.fecha === true && c.fecha === null) c.fecha = true;
      if (r.saldoFinal != null && (!c.ult || r.ate > c.ult.ate || (r.ate === c.ult.ate && r.linhas > c.ult.linhas))) c.ult = r;
      for (const d in r.dias || {}) {
        const x = r.dias[d], atual = c.dias[d];
        const s = x.prov ? 'pr' : x.sc ? 'sc' : x.ok ? 'ok' : 'nb';
        if (!atual || PESO[s] > PESO[atual]) c.dias[d] = s;
      }
    }
    const nomes = Object.keys(contas).sort();
    const comSaldo = nomes.filter(n => contas[n].ult);
    $('kCaixa').textContent = comSaldo.length ? mi(comSaldo.reduce((s, n) => s + contas[n].ult.saldoFinal, 0)) : '—';
    $('kSaldo').textContent = nomes.length ? nomes.filter(n => contas[n].fecha === true).length + ' / ' + nomes.length : '—';
    const ultimo = comSaldo.length ? comSaldo.map(n => contas[n].ult.ate).sort()[0] : '';
    $('kUltimo').textContent = dma(ultimo);

    // Período e mapa conta x dia (mês do último dia lido)
    const fimGeral = ext.length ? ext.map(r => r.ate).sort().pop() : '';
    $('periodo').textContent = 'PERÍODO · ' + (fimGeral ? fimGeral.slice(5, 7) + '/' + fimGeral.slice(0, 4) : '—');
    mapa(nomes, contas, fimGeral);
  }

  function mapa(nomes, contas, fim) {
    const mes = fim ? fim.slice(0, 7) : '';
    const nd = mes ? new Date(+mes.slice(0, 4), +mes.slice(5, 7), 0).getDate() : 31;
    let h = '<tr><th></th>';
    for (let d = 1; d <= nd; d++) h += '<th>' + String(d).padStart(2, '0') + '</th>';
    h += '</tr>';
    const linhas = nomes.length ? nomes : ['', '', '', '', '', ''];
    for (const n of linhas) {
      h += '<tr><td class="c">' + esc(n || 'Conta') + '</td>';
      for (let d = 1; d <= nd; d++) {
        const s = n ? contas[n].dias[mes + '-' + String(d).padStart(2, '0')] : '';
        h += '<td class="d' + (s ? ' ' + s : '') + '"></td>';
      }
      h += '</tr>';
    }
    $('mapa').innerHTML = h;
  }

  /* ---------- eventos ---------- */
  const entrada = $('entrada'), solte = $('solte');
  const abrir = () => entrada.click();
  $('btImportar').addEventListener('click', abrir);
  $('btEscolher').addEventListener('click', e => { e.stopPropagation(); abrir(); });
  solte.addEventListener('click', abrir);
  solte.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
  entrada.addEventListener('change', () => { receber(entrada.files); entrada.value = ''; });
  ['dragenter', 'dragover'].forEach(t => solte.addEventListener(t, e => { e.preventDefault(); solte.classList.add('sobre'); }));
  ['dragleave', 'drop'].forEach(t => solte.addEventListener(t, e => { e.preventDefault(); solte.classList.remove('sobre'); }));
  solte.addEventListener('drop', e => receber(e.dataTransfer.files));
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => e.preventDefault());
  $('btDescartar').addEventListener('click', () => { estado.arquivos = []; estado.vistos.clear(); desenhar(); });

  desenhar();
})();
