/* Lê o arquivo fora da tela principal, para a página não travar com arquivos grandes.
   Sem ctx: resumo do arquivo (reconhecimento). Com ctx: registros linha a linha para gravar. */
importScripts('../vendor/xlsx.full.min.js', 'leitores.js');
self.onmessage = e => {
  const m = e.data;
  if (m && m.ctx) self.postMessage(Leitores.registros(XLSX, m.u8, m.ctx));
  else self.postMessage(Leitores.ler(XLSX, m && m.u8 ? m.u8 : m));
};
