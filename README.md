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

## Gravação (Supabase)

- `sql/001_base.sql` — tabelas, permissões por linha (RLS) e funções. Multiempresa: cada pessoa só vê as empresas em que o e-mail dela está em `acessos`. O valor, a data, a conta e o histórico gravados nunca mudam; o que sai de uma importação fica inativo, com a importação que o tirou, e a última importação pode ser desfeita.
- `js/carga.js` — o que cada arquivo acrescenta e o que tira da base (regras da planilha v4.9: dia mais completo troca, continuação soma, provisório só até chegar o definitivo, relatório do ERP é foto que substitui o período, liquidadas somam).
- `js/gravar.js` — grava arquivo por arquivo, na ordem da planilha (extratos, depois relatórios pela data).
- `js/config.js` — endereço do projeto e a chave **pública**. A chave secreta não entra no repositório.
- O cadastro de cada empresa (contas, parâmetros) e os gabaritos ficam fora do repositório.

Testes:
- `node testes/carga_contra_planilha.js <pasta> <base_v49.json> <config.json>` — a carga, sem banco, contra a base gravada na planilha.
- `PGLITE=<pasta do pacote @electric-sql/pglite> node testes/gravar_banco_local.mjs <pasta> <base_v49.json> <config.json>` — a gravação completa num Postgres local com as mesmas tabelas e permissões: grava, regrava, desfaz e confere as travas.
