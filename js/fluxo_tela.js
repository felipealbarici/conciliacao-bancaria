/* Tela Fluxo de caixa: a aba Tesouraria da v4.9 na web. Lê a mesma base e o mesmo resultado do motor que a tela
   Conciliar (Conciliar.dados) e soma com fluxo.js. Nada é gravado aqui. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const A = () => window.App;
  const st = { ent: null, R: null, O: null, dia: '', carregando: false, aberto: '' };
  const SEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const ddmm = s => s.slice(8, 10) + '/' + s.slice(5, 7);
  const ddmmaa = s => ddmm(s) + '/' + s.slice(0, 4);
  const nomeMes = m => NOMES_MES[+m.slice(5, 7) - 1] + '/' + m.slice(2, 4);
  const fmt0 = v => { if (v == null) return ''; const a = Math.abs(v); if (a < 0.5) return '–'; const s = Math.round(a).toLocaleString('pt-BR'); return v < 0 ? '(' + s + ')' : s; };
  const fmt2 = v => { if (v == null) return ''; const a = Math.abs(v); if (a < 0.005) return '–'; const s = a.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return v < 0 ? '(' + s + ')' : s; };
  const exato = v => v == null ? '' : 'R$ ' + (+v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const td = (v, cls, extra) => '<td class="n' + (v < -0.004 ? ' neg' : '') + (cls ? ' ' + cls : '') + '" title="' + exato(v) + '"' + (extra || '') + '>' + fmt0(v) + '</td>';
  const td2 = (v, cls) => '<td class="n' + (v < -0.004 ? ' neg' : '') + (cls ? ' ' + cls : '') + '">' + fmt2(v) + '</td>';

  async function carregar() {
    if (st.carregando) return;
    st.carregando = true; $('fLendo').textContent = 'Lendo a base';
    try {
      const d = await Conciliar.dados();
      st.ent = d.ent; st.R = d.R;
      calcular();
    } catch (e) {
      $('fResumo').innerHTML = '<div class="vazio">' + A().esc(e.message) + '</div>';
    } finally { st.carregando = false; $('fLendo').textContent = ''; }
  }

  function calcular() {
    st.O = Fluxo.montar(st.ent, st.R, st.dia);
    const O = st.O;
    if (O.vazio) { $('fResumo').innerHTML = '<div class="vazio">Base vazia: importe os extratos e as contas a pagar e a receber no Painel.</div>'; return; }
    $('fDia').min = O.primeiro; $('fDia').max = O.ultimo; $('fDia').value = O.dia;
    $('fUlt').textContent = 'último extrato ' + ddmmaa(O.ultimo);
    desenhar();
  }

  function desenhar() {
    const O = st.O, s = O.res, D = O.dia;
    // ---- recebi e paguei tudo?
    const m = $('fMsg');
    if (s.tudo) { m.className = 'fx-msg ok'; m.textContent = '✔ Recebi e paguei tudo? Sim. Até ' + ddmm(D) + ' tudo o que vencia no mês foi recebido e pago, todo lançamento do banco está conciliado e os saldos batem.'; }
    else {
      let t = '✖ Recebi e paguei tudo? Ainda não. No mês até ' + ddmm(D) + ': ';
      if (Math.round(s.faltaReceber.mes) !== 0) t += 'faltam R$ ' + Math.round(s.faltaReceber.mes).toLocaleString('pt-BR') + ' a receber; ';
      if (Math.round(s.faltaPagar.mes) !== 0) t += 'faltam R$ ' + Math.round(s.faltaPagar.mes).toLocaleString('pt-BR') + ' a pagar; ';
      if (s.pendentes.mes > 0) t += s.pendentes.mes + ' lançamento(s) do banco sem título ou com valor diferente; ';
      if (s.contasNaoBatemAte > 0) t += s.contasNaoBatemAte + ' dia(s)-conta com saldo que não bate; ';
      m.className = 'fx-msg nao'; m.textContent = t + 'veja a Conciliação.';
    }
    const lin = (rot, a, b, c, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + rot + '</th>' + td2(a) + td2(b) + (c === undefined ? '<td></td>' : td2(c)) + '</tr>';
    const linQ = (rot, a, b) => '<tr><th>' + rot + '</th><td class="n">' + a + '</td><td class="n">' + b + '</td><td></td></tr>';
    $('fResumo').innerHTML = '<table class="fx-res"><thead><tr><th></th><th class="n">No dia ' + ddmm(D) + '</th><th class="n">No mês até o dia</th><th class="n">Ainda vence no mês</th></tr></thead><tbody>' +
      lin('A receber (títulos do Jacsys)', s.receber.dia, s.receber.mes, s.receber.resto) +
      lin('Recebido (casou com o extrato)', s.recebido.dia, s.recebido.mes) +
      lin('Falta receber', s.faltaReceber.dia, s.faltaReceber.mes, undefined, 'forte') +
      lin('A pagar (títulos do Jacsys)', s.pagar.dia, s.pagar.mes, s.pagar.resto) +
      lin('Pago (casou com o extrato)', s.pago.dia, s.pago.mes) +
      lin('Falta pagar', s.faltaPagar.dia, s.faltaPagar.mes, undefined, 'forte') +
      lin('Entradas no banco sem título (PIX, dinheiro, cartões)', s.entSemTit.dia, s.entSemTit.mes) +
      lin('Saídas no banco sem título', s.saiSemTit.dia, s.saiSemTit.mes) +
      lin('Caixa nos bancos no fim do dia', s.caixa, undefined, undefined, 'forte') +
      lin('Variação do caixa (no dia; no mês)', s.variacao.dia, s.variacao.mes) +
      linQ('Lançamentos do banco ainda pendentes (quantidade)', s.pendentes.dia, s.pendentes.mes) +
      '</tbody></table><p class="fx-nota">' + (!s.extratoNoDia ? 'Sem extrato neste dia.' : s.contasNaoBatemDia ? '✖ ' + s.contasNaoBatemDia + ' conta(s) com saldo que não bate com o extrato.' : '✔ Os saldos de todas as contas batem com o extrato.') +
      ' Previsto = título do Jacsys que vence no dia (fim de semana ou feriado: próximo dia útil). Recebido/pago = título que casou com o extrato.</p>';

    // ---- fluxo dia a dia
    const dias = O.dias, R0 = O.realizado, P0 = O.projetado;
    let h = '<table class="fx"><thead><tr><th class="c1">De ' + ddmm(dias[0].d) + ' a ' + ddmmaa(dias[dias.length - 1].d) + '</th><th class="c2 n">Realizado<br>no mês</th><th class="c3 n">Projetado<br>90 dias</th>';
    for (const c of dias) { const w = new Date(c.d + 'T12:00:00Z').getUTCDay(); h += '<th class="n' + (c.real ? '' : ' pj') + (w === 0 || w === 6 ? ' fds' : '') + '">' + ddmm(c.d) + '<small>' + SEM[w] + (c.real ? '' : ' · proj') + '</small></th>'; }
    h += '</tr></thead><tbody>';
    const linhaFx = (rot, f, cls, clicavel) => {
      let r = '<tr class="' + (cls || '') + '"><th class="c1">' + rot + '</th>' + td(f(R0, true), 'c2') + td(f(P0, false), 'c3');
      for (const c of dias) {
        const v = f(c, c.real);
        r += td(v, c.real ? '' : 'pj', clicavel && v != null && Math.abs(v) >= 0.005 ? ' data-d="' + c.d + '" data-lin="' + A().esc(clicavel) + '"' : '');
      }
      return r + '</tr>';
    };
    h += linhaFx('Saldo inicial do dia', c => c.ini, 'saldo');
    for (const fl of O.fluxos) {
      const ls = O.linhas.filter(l => l[2] === fl);
      if (ls.length === 1 && ls[0][1] === fl) { h += linhaFx(fl, c => c.lin[fl], 'fg', fl); continue; }
      h += linhaFx(fl, c => c.flx[fl], 'fg');
      for (const [, nome] of ls) h += linhaFx(nome, c => c.lin[nome], 'fi', nome);
    }
    h += linhaFx('Variação do caixa no dia', c => c.var, 'fg');
    h += linhaFx('Saldo final do dia', c => c.fim, 'saldo');
    h += linhaFx('Saldo nos extratos (conferência)', (c, re) => re ? c.extrato : null, 'conf');
    h += linhaFx('Diferença (tem de ser zero)', (c, re) => re ? c.dif : null, 'conf');
    h += linhaFx('Entradas ainda pendentes de conciliação', (c, re) => re ? c.pendE : null, 'conf');
    h += linhaFx('Saídas ainda pendentes de conciliação', (c, re) => re ? c.pendS : null, 'conf');
    $('fDias').innerHTML = h + '</tbody></table>';
    // barra de rolar para os lados também em cima da tabela
    $('fTopo').firstChild.style.width = $('fDias').scrollWidth + 'px';
    $('fTopo').scrollLeft = $('fDias').scrollLeft;
    // projeção cobre até onde vão os títulos
    const ta = s.titulosAte, d90 = dias[dias.length - 1].d, fd = x => x ? ddmmaa(x) : 'nenhum título';
    $('fNota').textContent = 'O realizado usa o extrato, cada lançamento na linha que a conciliação deu (o que ainda está pendente fica na linha sugerida; o quanto está pendente aparece nas duas últimas linhas). ' +
      'O projetado usa os títulos do Jacsys que vencem em cada dia útil. Contas a pagar vencem até ' + fd(ta.pagar) + '; a receber (boletos) até ' + fd(ta.boletos) + '; cartões até ' + fd(ta.cartoes) +
      '. A projeção só vai até onde vão os títulos: para cobrir os 90 dias, importe os relatórios com vencimento até ' + ddmmaa(d90) + '. Clique num valor para ver o que está dentro.';
    desenharAberto();

    // ---- saldo por conta no dia
    let tc = '<table class="fx-res"><thead><tr><th>Conta</th><th class="n">Fim do dia anterior</th><th class="n">Entradas no dia</th><th class="n">Saídas no dia</th><th class="n">Fim do dia</th><th>Extrato do dia</th></tr></thead><tbody>';
    const tt = { ant: 0, en: 0, sa: 0, fim: 0 };
    for (const c of O.contas) {
      tt.ant += c.ant; tt.en += c.en; tt.sa += c.sa; tt.fim += c.fim;
      tc += '<tr><th>' + A().esc(c.conta) + '</th>' + td2(c.ant) + td2(c.en) + td2(c.sa) + td2(c.fim) + '<td class="st">' + (!c.temExtrato ? 'sem movimento' : c.bate ? 'saldo bate' : '<b>saldo não bate</b>') + '</td></tr>';
    }
    $('fContas').innerHTML = tc + '<tr class="forte"><th>Total nos bancos</th>' + td2(tt.ant) + td2(tt.en) + td2(tt.sa) + td2(tt.fim) + '<td></td></tr></tbody></table>';

    // ---- mês a mês
    const ms = O.meses;
    let mm = '<table class="fx-res mm"><thead><tr><th>Fluxo de caixa (método direto)</th>' + ms.map(x => '<th class="n">' + nomeMes(x.m) + '</th>').join('') + '</tr></thead><tbody>';
    const rowM = (rot, f, cls, dec) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + rot + '</th>' + ms.map(x => dec === 'q' ? '<td class="n">' + f(x) + '</td>' : dec === 'p' ? '<td class="n">' + (f(x) * 100).toFixed(1).replace('.', ',') + '%</td>' : td2(f(x))).join('') + '</tr>';
    for (const fl of O.fluxos) {
      const ls = O.linhas.filter(l => l[2] === fl);
      if (ls.length === 1 && ls[0][1] === fl) { mm += rowM(fl, x => x.lin[fl], 'fg'); continue; }
      mm += rowM(fl, x => x.flx[fl], 'fg');
      for (const [, nome] of ls) mm += rowM(nome, x => x.lin[nome], 'fi');
    }
    mm += rowM('Variação do caixa no mês', x => x.var, 'fg');
    mm += '<tr class="sep"><th colspan="' + (ms.length + 1) + '">Saldo no fim do mês, por conta</th></tr>';
    for (const c of O.contas) mm += rowM(A().esc(c.conta), x => x.conta[c.conta], 'fi');
    mm += rowM('Total nos bancos', x => x.total, 'forte');
    mm += rowM('Conferência: variação do saldo − variação do caixa (tem de dar zero)', x => x.confere, 'conf');
    mm += '<tr class="sep"><th colspan="' + (ms.length + 1) + '">Conciliação do mês</th></tr>';
    mm += rowM('Lançamentos no banco', x => x.qtd.toLocaleString('pt-BR'), 'fi', 'q') + rowM('Casados com título', x => x.casados.toLocaleString('pt-BR'), 'fi', 'q') +
      rowM('Classificados sem título', x => x.classificados.toLocaleString('pt-BR'), 'fi', 'q') + rowM('Pendentes', x => x.pendentes.toLocaleString('pt-BR'), 'fi', 'q') +
      rowM('% resolvido', x => x.resolvido, 'fi', 'p') + rowM('Títulos a receber no mês (R$)', x => x.receber, 'fi') + rowM('&nbsp;&nbsp;&nbsp;recebidos (casaram com o extrato)', x => x.recebido, 'fi') +
      rowM('Títulos a pagar no mês (R$)', x => x.pagar, 'fi') + rowM('&nbsp;&nbsp;&nbsp;pagos (casaram com o extrato)', x => x.pago, 'fi');
    $('fMeses').innerHTML = mm + '</tbody></table>';
  }

  // o que está dentro de um valor do fluxo
  function desenharAberto() {
    const box = $('fAberto');
    if (!st.aberto) { box.innerHTML = ''; return; }
    const [d, lin] = st.aberto.split('||');
    const col = st.O.dias.find(c => c.d === d);
    const itens = col ? Fluxo.abrir(st.ent, st.R, st.O, d, lin) : [];
    const esc = A().esc;
    let h = '<div class="fx-aberto"><div class="fx-ab-cab"><b>' + esc(lin) + ' · ' + ddmmaa(d) + ' · ' + (col && col.real ? 'realizado (extrato)' : 'projetado (títulos do Jacsys)') + '</b>' +
      '<span class="esp"></span><span>' + itens.length + ' ' + (col && col.real ? 'lançamento(s)' : 'título(s)') + ' · ' + exato(col ? col.lin[lin] : 0) + '</span><button class="btn" data-fechar="1">Fechar</button></div>';
    if (col && col.real) {
      h += '<table class="fx-res"><thead><tr><th>Conta</th><th>Histórico</th><th>Documento</th><th class="n">Valor</th><th>Situação</th><th>Com o quê</th></tr></thead><tbody>' +
        itens.map(o => '<tr><td>' + esc(o.l.conta) + '</td><td>' + esc(o.l.h) + '</td><td>' + esc(o.l.doc) + '</td>' + td2(o.l.v) + '<td>' + esc(o.r.sit) + '</td><td>' + esc(o.r.nota || '') + '</td></tr>').join('');
      const g = (st.ent.plano.gravame || []).filter(x => x[0] === d);
      if (g.length && /cart[aã]o|Garantia/i.test(lin)) h += g.map(x => '<tr><td colspan="3">Recebível da Cielo retido em garantia (' + esc(x[2] || '') + ')</td>' + td2(/Garantia/i.test(lin) ? -x[1] : +x[1]) + '<td colspan="2">cadastro, Plano e regras</td></tr>').join('');
      h += '</tbody></table>';
    } else {
      h += '<table class="fx-res"><thead><tr><th>Tipo</th><th>Vencimento</th><th>Documento</th><th>Nome</th><th>Histórico</th><th class="n">Valor</th><th>Situação</th></tr></thead><tbody>' +
        itens.map(o => '<tr><td>' + esc(o.t.tipo) + '</td><td>' + ddmmaa(o.t.d) + '</td><td>' + esc(o.t.doc) + '</td><td>' + esc(o.t.nome) + '</td><td>' + esc(o.t.hist) + '</td>' + td2(o.t.mov === 'Saída' ? -o.t.v : +o.t.v) + '<td>' + esc(o.r.sit) + '</td></tr>').join('') + '</tbody></table>';
    }
    box.innerHTML = h + '</div>';
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  let rolando = '';
  $('fTopo').addEventListener('scroll', () => { if (rolando === 'g') { rolando = ''; return; } rolando = 't'; $('fDias').scrollLeft = $('fTopo').scrollLeft; });
  $('fDias').addEventListener('scroll', () => { if (rolando === 't') { rolando = ''; return; } rolando = 'g'; $('fTopo').scrollLeft = $('fDias').scrollLeft; });
  $('fDias').addEventListener('click', e => {
    const c = e.target.closest('td[data-d]'); if (!c) return;
    const k = c.dataset.d + '||' + c.dataset.lin;
    st.aberto = st.aberto === k ? '' : k;
    document.querySelectorAll('#fDias td.sel').forEach(x => x.classList.remove('sel'));
    if (st.aberto) c.classList.add('sel');
    desenharAberto();
  });
  $('fAberto').addEventListener('click', e => { if (e.target.closest('[data-fechar]')) { st.aberto = ''; document.querySelectorAll('#fDias td.sel').forEach(x => x.classList.remove('sel')); desenharAberto(); } });
  $('fDia').addEventListener('change', () => { st.dia = $('fDia').value; st.aberto = ''; if (st.ent) calcular(); });
  $('fHoje').addEventListener('click', () => { st.dia = ''; st.aberto = ''; if (st.ent) calcular(); });
  $('fAtualizar').addEventListener('click', () => { Conciliar.invalidar(); carregar(); });

  Fluxo.tela = {
    // sempre pede a base à tela Conciliar: se ela já está lida, volta na hora com o resultado mais novo do motor
    abrir() { $('fOlho').textContent = $('olho').textContent; carregar(); },
    invalidar() { if (!$('vFluxo').hidden) carregar(); }
  };
})();
