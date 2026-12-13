/* Prova da gravação num Postgres local (PGlite), com as mesmas tabelas, permissões e funções do Supabase.
   1) grava os mesmos arquivos da planilha v4.9 e compara a base ativa com ela, linha a linha;
   2) grava tudo de novo: nada pode mudar;
   3) desfaz a última importação e grava de novo: tem de voltar igual;
   4) confere as travas: número não muda, quem não tem acesso não vê nada, linha não entra ativa.
   Uso: PGLITE=<pasta node_modules/@electric-sql/pglite> node testes/gravar_banco_local.mjs <pasta> <base_v49.json> <config.json> */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { pathToFileURL } from 'url';
const require = createRequire(import.meta.url);
const { PGlite } = await import(pathToFileURL(path.join(process.env.PGLITE, 'dist', 'index.js')).href);
const XLSX = require('../vendor/xlsx.full.min.js'), L = require('../js/leitores.js'), G = require('../js/gravar.js');
const [pasta, arqBase, arqCfg] = process.argv.slice(2);
const gab = JSON.parse(fs.readFileSync(arqBase, 'utf8')), cfg = JSON.parse(fs.readFileSync(arqCfg, 'utf8'));
const aqui = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
let falhas = 0;
const confere = (ok, rot) => { console.log((ok ? 'OK    ' : 'FALHA ') + rot); if (!ok) falhas++; };

const pg = new PGlite();
await pg.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`);
await pg.exec(fs.readFileSync(path.join(aqui, '..', 'sql', '001_base.sql'), 'utf8'));
// cadastro de teste (como administrador)
const emp = (await pg.query(`insert into empresas (nome) values ('Teste') returning id`)).rows[0].id;
await pg.query(`insert into acessos (empresa_id, email, papel) values ($1, 'teste@exemplo.com', 'admin')`, [emp]);
for (const [n, nome] of Object.entries(cfg.contas)) await pg.query(`insert into contas (empresa_id, numero, nome) values ($1, $2, $3)`, [emp, n, nome]);
await pg.query(`insert into parametros (empresa_id, horiz, liq_ign_cob, liq_ign_conta) values ($1, $2, $3, $4)`, [emp, cfg.horiz, cfg.liqIgnCob, cfg.liqIgnConta]);

const comoUsuario = async (email, sub) => {
  await pg.exec(`reset role`);
  await pg.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub, email, role: 'authenticated' })]);
  await pg.exec(`set role authenticated`);
};
await comoUsuario('teste@exemplo.com', '00000000-0000-0000-0000-000000000001');

const um = async (sql, p) => (await pg.query(sql, p)).rows[0];
const db = {
  empresa: emp, contas: cfg.contas, cfg: { horiz: cfg.horiz, liqIgnCob: cfg.liqIgnCob, liqIgnConta: cfg.liqIgnConta },
  inicio: async () => { const d = (await um(`select inicio_extratos($1) as d`, [emp])).d; return d ? new Date(d).toISOString().slice(0, 10) : ''; },
  baseLan: async c => (await um(`select base_lancamentos($1, $2) as j`, [emp, c])).j,
  baseTit: async t => (await um(`select base_titulos($1, $2) as j`, [emp, t])).j,
  abrir: async m => +(await um(`select abrir_importacao($1) as id`, [JSON.stringify(m)])).id,
  inserir: async (tab, linhas) => {
    const cols = Object.keys(linhas[0]);
    await pg.query(`insert into ${tab} (${cols.join(',')}) select ${cols.join(',')} from jsonb_populate_recordset(null::${tab}, $1)`, [JSON.stringify(linhas)]);
  },
  fechar: async (id, fl, ft, nl, nt) => { await pg.query(`select fechar_importacao($1, $2, $3, $4, $5)`, [id, fl, ft, nl, nt]); },
  cancelar: async id => { await pg.query(`select cancelar_importacao($1)`, [id]); }
};

const todos = [];
(function anda(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) anda(p); else todos.push(p); } })(pasta);
const citados = new Set([...gab.lan.map(l => l[7]), ...gab.tit.map(t => t[12])]);
const silencio = () => { const w = console.warn, e = console.error; console.warn = console.error = () => {}; return () => { console.warn = w; console.error = e; }; };
const arqs = todos.filter(p => citados.has(path.basename(p))).map(p => {
  const volta = silencio(); const res = L.ler(XLSX, new Uint8Array(fs.readFileSync(p))); volta();
  return { nome: path.basename(p), caminho: p, tamanho: fs.statSync(p).size, modificado: fs.statSync(p).mtimeMs, tipo: res.tipo, tipoNome: res.nome };
});
const registros = async (arq, ctx) => { const volta = silencio(); try { return L.registros(XLSX, new Uint8Array(fs.readFileSync(arq.caminho)), ctx); } finally { volta(); } };

async function rodada(rot) {
  const t0 = Date.now();
  const r = await G.gravar(arqs, db, registros);
  const c = {}; for (const x of r) c[x.r.situacao] = (c[x.r.situacao] || 0) + 1;
  const erros = r.filter(x => x.r.situacao === 'erro' || x.r.situacao === 'nao');
  console.log(`${rot}: ${arqs.length} arquivos em ${((Date.now() - t0) / 1000).toFixed(1)} s ·`, JSON.stringify(c));
  for (const e of erros) console.log('   ', e.arq.nome, '→', e.r.situacao, e.r.obs);
  return r;
}

const f2 = v => (Math.round(v * 100) / 100).toFixed(2);
async function comparaComPlanilha(rot) {
  const lan = (await pg.query(`select c.nome, l.data, l.historico, l.documento, l.valor, l.saldo, l.provisorio from lancamentos l
     join contas c on c.empresa_id = l.empresa_id and c.numero = l.conta where l.ativo`)).rows;
  const tit = (await pg.query(`select tipo, data, documento, nome, historico, centro, conta_erp, cobranca, plano, valor, movimento from titulos where ativo`)).rows;
  const iso = d => new Date(d).toISOString().slice(0, 10);
  const meus = [...lan.map(l => ['L', l.nome, iso(l.data), l.historico.trim(), l.documento.trim(), f2(+l.valor), f2(+l.saldo), l.provisorio ? 'prov' : 'def'].join('|')),
                ...tit.map(t => ['T', t.tipo, iso(t.data), t.documento, t.nome, t.historico, t.centro, t.conta_erp, t.cobranca, t.plano, f2(+t.valor), t.movimento].map(x => String(x).trim()).join('|'))];
  const deles = [...gab.lan.map(l => ['L', l[0], l[1], l[2], l[3], f2(l[4]), f2(l[5]), l[6].startsWith('-') ? 'prov' : 'def'].join('|')),
                 ...gab.tit.map(t => ['T', t[0], t[1], t[2], t[3], t[4], t[5], t[6], t[7], t[8], f2(t[9]), t[10]].join('|'))];
  const m = new Map(); for (const k of deles) m.set(k, (m.get(k) || 0) + 1);
  let iguais = 0, sobra = 0; for (const k of meus) { const n = m.get(k) || 0; if (n) { m.set(k, n - 1); iguais++; } else sobra++; }
  let falta = 0; for (const n of m.values()) falta += n;
  confere(sobra === 0 && falta === 0, `${rot}: base ativa = planilha (lançamentos ${lan.length}, títulos ${tit.length}; iguais ${iguais}, só na base ${sobra}, só na planilha ${falta})`);
}

await rodada('1ª gravação');
await comparaComPlanilha('1ª gravação');

// gravar de novo o que já está na base mais nova (extratos e o último relatório de cada tipo) não muda nada
const ultimos = new Map();
for (const a of G.ordenar(arqs)) if (a.tipo !== 'extrato') ultimos.set(a.tipo, a);
const soNovos = arqs.filter(a => a.tipo === 'extrato' || ultimos.get(a.tipo) === a);
const rN = await G.gravar(soNovos, db, registros);
const mudouN = rN.filter(x => x.r.situacao !== 'igual');
confere(mudouN.length === 0, `regravar extratos e o último relatório de cada tipo (${soNovos.length} arquivos): nenhum muda a base` +
  (mudouN.length ? ' — mudaram: ' + mudouN.map(x => x.arq.nome).join(' ; ') : ''));
// regravar todos, na ordem: relatório antigo troca o período dele e o mais novo troca de volta, como na planilha; o fim tem de ser igual
const r2 = await rodada('2ª gravação de todos os arquivos');
await comparaComPlanilha('2ª gravação');

const ult = await um(`select id, arquivo from importacoes where situacao = 'gravada' order by fechada_em desc limit 1`);
const pen = await um(`select id from importacoes where situacao = 'gravada' order by fechada_em desc offset 1 limit 1`);
let erroPen = '';
try { await pg.query(`select desfazer_importacao($1)`, [pen.id]); } catch (e) { erroPen = e.message; }
confere(/última/.test(erroPen), 'desfazer a penúltima é recusado');
await pg.query(`select desfazer_importacao($1)`, [ult.id]);
const depois = await um(`select count(*)::int n from titulos where ativo`);
console.log(`   desfeita: ${ult.arquivo} (títulos ativos agora ${depois.n})`);
await rodada('3ª gravação depois de desfazer');
await comparaComPlanilha('3ª gravação');

let e1 = ''; try { await pg.query(`update lancamentos set valor = valor + 1 where id = (select min(id) from lancamentos)`); } catch (e) { e1 = e.message; }
confere(e1 !== '', 'usuário não consegue mudar o valor de um lançamento (' + (e1 || 'aceitou') + ')');
await pg.exec('reset role');
let e2 = ''; try { await pg.query(`update lancamentos set valor = valor + 1 where id = (select min(id) from lancamentos)`); } catch (e) { e2 = e.message; }
confere(/não pode ser alterado/.test(e2), 'nem o administrador muda o valor de um lançamento (' + (e2 || 'aceitou') + ')');
await comoUsuario('teste@exemplo.com', '00000000-0000-0000-0000-000000000001');
let e3 = ''; try { await pg.query(`insert into lancamentos (empresa_id, conta, data, valor, importacao_id, ativo) values ($1, '1', '2026-11-01', 1, $2, true)`, [emp, ult.id]); } catch (e) { e3 = e.message; }
confere(e3 !== '', 'linha não entra ativa nem fora de importação aberta');
await comoUsuario('outro@exemplo.com', '00000000-0000-0000-0000-000000000002');
const vis = await um(`select (select count(*) from lancamentos)::int l, (select count(*) from titulos)::int t, (select count(*) from empresas)::int e, base_titulos($1, array['A pagar']) j`, [emp]);
confere(vis.l === 0 && vis.t === 0 && vis.e === 0 && vis.j.length === 0, `quem não tem acesso não vê nada (lançamentos ${vis.l}, títulos ${vis.t}, empresas ${vis.e})`);
let e4 = ''; try { await pg.query(`select abrir_importacao($1)`, [JSON.stringify({ empresa_id: emp, arquivo: 'x', tipo: 'x' })]); } catch (e) { e4 = e.message; }
confere(/Sem acesso/.test(e4), 'quem não tem acesso não grava');
await pg.exec('reset role');
await pg.query(`select set_config('request.jwt.claims', '', false)`);
await pg.exec('set role anon');
let e5 = ''; try { await pg.query(`select count(*) from lancamentos`); } catch (e) { e5 = e.message; }
confere(e5 !== '', 'sem login não lê nada (' + (e5 || 'leu') + ')');

console.log('\nfalhas:', falhas);
process.exit(falhas ? 1 : 0);
