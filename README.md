# Conciliação bancária

Sistema de conciliação bancária da Northbearing, por empresa.

## Fase 1 · Painel e importação

- `index.html` — a página.
- `js/leitores.js` — reconhece cada arquivo pelo conteúdo (cabeçalho), nunca pelo nome, e confere o saldo dos extratos (saldo anterior + valor = saldo, linha a linha).
- `js/app.js` — tela: importação, conferência, painel e mapa conta × dia.
- `js/trabalhador.js` — leitura fora da tela principal.
- `vendor/xlsx.full.min.js` — SheetJS 0.20.3 (Apache 2.0), leitura de .xls, .xlsx e HTML.
- `testes/reconhecer_pasta.js` — roda o reconhecimento sobre uma pasta: `node testes/reconhecer_pasta.js "C:\pasta"`.
- `testes/texto_e_ofx.js` — converte arquivos reais em CSV e TXT em memória e confere que o resultado é o mesmo; testa também um OFX fictício.

Formatos lidos: `.xls`, `.xlsx`, HTML salvo como `.xls`, `.csv` e `.txt` (separador `;`, tabulação, `|` ou `,`; UTF-8 ou Windows-1252) e `.ofx`. PDF e imagem não são lidos.

Nesta fase os arquivos são lidos no navegador de quem importa. Nada é enviado nem gravado.

Este repositório guarda só código. Extratos, relatórios e planilhas nunca entram aqui (ver `.gitignore`).
