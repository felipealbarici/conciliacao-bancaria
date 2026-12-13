/* Cópia da base no navegador (IndexedDB), para abrir rápido: lançamentos e títulos só são lidos de novo quando
   conc_versao muda (importação gravada ou desfeita); o resultado do motor só é refeito quando muda a base, uma decisão,
   o cadastro ou o próprio motor. Sair apaga a cópia. */
(function () {
  'use strict';
  const BANCO = 'conciliacao', LOJA = 'copia';
  const abrir = () => new Promise((ok, er) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
    r.onsuccess = () => ok(r.result); r.onerror = () => er(r.error);
  });
  async function ler(chave) {
    try {
      const db = await abrir();
      return await new Promise(ok => { const q = db.transaction(LOJA).objectStore(LOJA).get(chave); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); });
    } catch (e) { return null; }
  }
  async function gravar(chave, valor) {
    try {
      const db = await abrir();
      await new Promise(ok => { const t = db.transaction(LOJA, 'readwrite'); t.objectStore(LOJA).put(valor, chave); t.oncomplete = ok; t.onerror = ok; t.onabort = ok; });
    } catch (e) { /* sem cópia: a próxima abertura lê da base */ }
  }
  function apagar() { try { indexedDB.deleteDatabase(BANCO); } catch (e) { /* nada */ } }
  // impressão digital curta de um texto (FNV-1a)
  function marca(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36) + ':' + s.length; }
  window.Copia = { ler, gravar, apagar, marca };
})();
