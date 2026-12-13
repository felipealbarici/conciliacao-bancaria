/* Gravar: leva os arquivos para a base, um por vez, na mesma ordem da planilha (extratos primeiro, depois os relatórios
   pela data). Para cada arquivo: lê a base ativa, calcula o que sai e o que entra (carga.js), abre a importação,
   grava as linhas novas inativas e fecha a importação, que troca tudo de uma vez.
   db = { empresa, contas:{numero:nome}, cfg, inicio(), baseLan(conta), baseTit(tipos), abrir(meta),
          inserir(tabela, linhas), fechar(id, foraLan, foraTit, nLan, nTit), cancelar(id) }
   registros(arq, ctx) = leitura linha a linha do arquivo (leitores.js, direto ou no trabalhador) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./carga.js'), require('./leitores.js'));
  else root.Gravar = factory(root.Carga, root.Leitores);
})(typeof self !== 'undefined' ? self : this, function (Carga, Leitores) {
  'use strict';
  const LOTE = 2000;
  const menos7 = iso => (iso ? new Date(Date.parse(iso + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10) : '');

  function ordenar(arqs) {
    return arqs.slice().sort((a, b) => {
      const ea = a.tipo === 'extrato' ? 0 : 1, eb = b.tipo === 'extrato' ? 0 : 1;
      if (ea !== eb) return ea - eb;
      if (ea === 1) {
        const da = Leitores.dataBase(a.nome, a.modificado), dbb = Leitores.dataBase(b.nome, b.modificado);
        if (da !== dbb) return da < dbb ? -1 : 1;
      }
      return a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0;
    });
  }

  const linhaLan = l => ({ conta: l.conta, data: l.d, historico: l.h || '', documento: l.doc || '', valor: l.v, saldo: l.sd, provisorio: !!l.prov, linha_arquivo: l.lin || null });
  const linhaTit = t => ({ tipo: t.tipo, data: t.d, documento: t.doc || '', nome: t.nome || '', historico: t.hist || '', centro: t.cen || '',
    conta_erp: t.cj || '', cobranca: t.cob || '', plano: t.plano || '', valor: t.v, movimento: t.mov, data_relatorio: t.db || null, chave: t.chave });

  async function um(arq, db, registros) {
    const ctx = Object.assign({ nome: arq.nome, modificado: arq.modificado, contas: db.contas, dIni: menos7(await db.inicio()) }, db.cfg);
    const reg = await registros(arq, ctx);
    if (!reg || !reg.classe) return { situacao: 'nao', obs: (reg && reg.erro) || 'Não reconhecido' };
    const meta = { empresa_id: db.empresa, arquivo: arq.nome, tamanho: arq.tamanho || null, tipo: arq.tipoNome || '', conta: '', data_relatorio: reg.db || '',
                   de: '', ate: '', linhas: 0, resumo: {} };
    let foraLan = [], foraTit = [], novosLan = [], novosTit = [];

    if (reg.classe === 'extrato') {
      if (!reg.conta || !(reg.conta in db.contas)) return { situacao: 'nao', obs: 'Conta fora do cadastro' };
      if (!reg.lancs.length) return { situacao: 'nao', obs: reg.erro || 'Sem lançamentos' };
      const base = (await db.baseLan(reg.conta)).map(x => ({ id: x[0], d: x[1], h: x[2], doc: x[3], v: +x[4], sd: x[5] == null ? null : +x[5], prov: !!x[6], lin: x[7] }));
      const r = Carga.extrato(base, reg.conta, reg.lancs);
      foraLan = r.fora.map(b => b.id);
      novosLan = r.inserir.map(l => linhaLan(Object.assign({ conta: reg.conta }, l)));
      Object.assign(meta, { conta: reg.conta, de: r.resumo.de, ate: r.resumo.ate, linhas: r.resumo.linhas,
        resumo: { banco: reg.banco, trocados: r.resumo.trocados, completados: r.resumo.completados } });
    } else if (reg.classe === 'foto') {
      if (!reg.titulos.length) return { situacao: 'nao', obs: reg.erro || 'Sem títulos' };
      const tipos = [...new Set(reg.passos.map(p => p.tipo))];
      const base = (await db.baseTit(tipos)).map(x => ({ id: x[0], tipo: x[1], chave: x[2], d: x[3], v: +x[4] }));
      const r = Carga.foto(base, reg);
      // o mesmo relatório gravado de novo tira e põe exatamente os mesmos títulos: não muda nada
      const sai = new Map();
      for (const b of r.fora) sai.set(b.chave, (sai.get(b.chave) || 0) + 1);
      let igual = r.fora.length === r.inserir.length;
      for (const t of r.inserir) { if (!igual) break; const n = sai.get(t.chave) || 0; if (n) sai.set(t.chave, n - 1); else igual = false; }
      if (igual) return { situacao: 'igual', novos: 0, saidos: 0 };
      foraTit = r.fora.map(b => b.id);
      novosTit = r.inserir.map(linhaTit);
      const ds = reg.titulos.map(t => t.d).sort();
      Object.assign(meta, { de: ds[0], ate: ds[ds.length - 1], linhas: reg.titulos.length,
        resumo: { foraHorizonte: reg.foraHorizonte || 0, recebidos: reg.recebidos || 0, gravame: reg.gravame || 0, foraCadastro: reg.foraCadastro || 0 } });
    } else if (reg.classe === 'liquidadas') {
      if (!reg.titulos.length) return { situacao: 'nao', obs: 'Sem títulos' };
      const base = (await db.baseTit(['Liquidado'])).map(x => ({ id: x[0], tipo: x[1], chave: x[2], d: x[3], v: +x[4] }));
      const r = Carga.liquidadas(base, reg, null);
      foraTit = r.fora.map(b => b.id);
      novosTit = r.inserir.map(linhaTit);
      const ds = reg.titulos.map(t => t.d).sort();
      Object.assign(meta, { de: ds[0], ate: ds[ds.length - 1], linhas: reg.titulos.length,
        resumo: { ignoradas: reg.ignoradas, comVale: reg.comVale, anteriores: reg.anteriores, comCredito: reg.comCredito, credito: reg.credito, atualizados: r.resumo.atualizados } });
    } else return { situacao: 'nao', obs: 'Não reconhecido' };

    if (!foraLan.length && !foraTit.length && !novosLan.length && !novosTit.length) return { situacao: 'igual', novos: 0, saidos: 0 };

    const id = await db.abrir(meta);
    try {
      for (let i = 0; i < novosLan.length; i += LOTE)
        await db.inserir('lancamentos', novosLan.slice(i, i + LOTE).map(x => Object.assign({ empresa_id: db.empresa, importacao_id: id }, x)));
      for (let i = 0; i < novosTit.length; i += LOTE)
        await db.inserir('titulos', novosTit.slice(i, i + LOTE).map(x => Object.assign({ empresa_id: db.empresa, importacao_id: id }, x)));
      await db.fechar(id, foraLan, foraTit, novosLan.length, novosTit.length);
    } catch (e) {
      try { await db.cancelar(id); } catch (_) { /* fica como "gravando" e não vale */ }
      throw e;
    }
    return { situacao: 'gravado', id, novos: novosLan.length + novosTit.length, saidos: foraLan.length + foraTit.length };
  }

  /* arqs = [{ nome, tamanho, modificado, tipo ('extrato' | outros), tipoNome }]; aviso(arq, resultado) a cada arquivo */
  async function gravar(arqs, db, registros, aviso) {
    const saida = [];
    for (const arq of ordenar(arqs)) {
      let r;
      try { r = await um(arq, db, registros); }
      catch (e) { r = { situacao: 'erro', obs: String((e && e.message) || e) }; }
      saida.push({ arq, r });
      if (aviso) aviso(arq, r);
    }
    return saida;
  }

  return { gravar, ordenar };
});
