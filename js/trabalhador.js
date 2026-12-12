/* Lê o arquivo fora da tela principal, para a página não travar com arquivos grandes. */
importScripts('../vendor/xlsx.full.min.js', 'leitores.js');
self.onmessage = e => self.postMessage(Leitores.ler(XLSX, e.data));
