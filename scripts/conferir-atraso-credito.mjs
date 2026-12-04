#!/usr/bin/env node
/**
 * Conferência do ATRASO com o crédito parado abatido, RODANDO (30/11/2026).
 *
 *   cd apprutea_android && node scripts/conferir-atraso-credito.mjs
 *
 * `src/utils/atraso.ts` é o espelho, no app, de `fn_parcelas_saldo_efetivo`
 * e `fn_atraso_emprestimo` (sql/2026-11-30_atraso_abate_credito.sql). O
 * arquivo é compilado e as funções são CHAMADAS contra valores escritos À
 * MÃO — não contra uma segunda implementação (lição da quitação: duas contas
 * concordando não provam nada quando leem a mesma entrada).
 *
 * O caso que originou: Adilson Rodrigo (16.1 Fortuna), 4 x 300 semanal,
 * pagou 600 com 600 vencidos e aparecia atrasado.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = fileURLToPath(new URL('.', import.meta.url));
const RAIZ = join(AQUI, '..');

const saida = mkdtempSync(join(tmpdir(), 'conf-atraso-'));
try {
  execFileSync(
    process.execPath,
    [
      join(RAIZ, 'node_modules', 'typescript', 'bin', 'tsc'),
      join('src', 'utils', 'atraso.ts'),
      '--outDir', saida,
      '--target', 'es2020',
      '--module', 'esnext',
      '--moduleResolution', 'bundler',
      '--skipLibCheck',
    ],
    { cwd: RAIZ, stdio: 'pipe' }
  );
} catch (e) {
  console.log('\nREPROVADO -- src/utils/atraso.ts nao compila.\n');
  console.log(String(e.stdout || e.message));
  process.exit(1);
}
renameSync(join(saida, 'atraso.js'), join(saida, 'atraso.mjs'));
const { atrasoDoEmprestimo, saldoEfetivoParcelas } = await import(pathToFileURL(join(saida, 'atraso.mjs')).href);

const P = (chave, numero_parcela, data_vencimento, status, valor_saldo, saldo_excedente = 0) =>
  ({ chave, numero_parcela, data_vencimento, status, valor_saldo, saldo_excedente });

const ADILSON = [
  P('p1', 1, '2026-11-19', 'PAGO', 0, 300),
  P('p2', 2, '2026-11-26', 'PENDENTE', 300),
  P('p3', 3, '2026-12-03', 'PENDENTE', 300),
  P('p4', 4, '2026-12-10', 'PENDENTE', 300),
];

const CASOS = [
  ['Adilson em 30/11: o credito cobre a parcela 2', ADILSON, '2026-11-30',
    { vencidas: 0, valorVencido: 0, vencimentoMaisAntigo: null }],
  ['Adilson em 04/12: a parcela 3 venceu e nao esta coberta', ADILSON, '2026-12-04',
    { vencidas: 1, valorVencido: 300, vencimentoMaisAntigo: '2026-12-03' }],
  ['Adilson no dia da parcela 3: no prazo', ADILSON, '2026-12-03',
    { vencidas: 0, valorVencido: 0, vencimentoMaisAntigo: null }],
  ['sem credito: duas vencidas', [
      P('a', 1, '2026-11-01', 'PENDENTE', 100), P('b', 2, '2026-11-02', 'VENCIDO', 100),
      P('c', 3, '2026-12-01', 'PENDENTE', 100)], '2026-11-30',
    { vencidas: 2, valorVencido: 200, vencimentoMaisAntigo: '2026-11-01' }],
  ['credito cobre uma e meia: sobra 50 na segunda', [
      P('a', 1, '2026-11-01', 'PAGO', 0, 150), P('b', 2, '2026-11-02', 'PENDENTE', 100),
      P('c', 3, '2026-11-03', 'PENDENTE', 100), P('d', 4, '2026-12-01', 'PENDENTE', 100)], '2026-11-30',
    { vencidas: 1, valorVencido: 50, vencimentoMaisAntigo: '2026-11-03' }],
  ['parcial antiga: o credito cobre o que falta nela primeiro', [
      P('a', 1, '2026-11-01', 'PARCIAL', 40), P('b', 2, '2026-11-02', 'PAGO', 0, 40),
      P('c', 3, '2026-11-03', 'PENDENTE', 100)], '2026-11-30',
    { vencidas: 1, valorVencido: 100, vencimentoMaisAntigo: '2026-11-03' }],
  ['entrada fora de ordem, numeros em texto, cancelada ignorada', [
      P('c', 3, '2026-11-03', 'PENDENTE', '100.00'), P('x', 9, '2026-10-01', 'CANCELADO', '500.00'),
      P('a', 1, '2026-11-01', 'PAGO', '0', '100.00'), P('b', 2, '2026-11-02', 'PENDENTE', '100.00')], '2026-11-30',
    { vencidas: 1, valorVencido: 100, vencimentoMaisAntigo: '2026-11-03' }],
  ['credito maior que tudo: nada atrasado', [
      P('a', 1, '2026-11-01', 'PAGO', 0, 999), P('b', 2, '2026-11-02', 'PENDENTE', 100)], '2026-11-30',
    { vencidas: 0, valorVencido: 0, vencimentoMaisAntigo: null }],
  ['sem dia operacional: nada atrasado', ADILSON, '',
    { vencidas: 0, valorVencido: 0, vencimentoMaisAntigo: null }],
];

let falhas = 0;
console.log('\nA. atraso com credito abatido');
for (const [nome, parcelas, dia, espera] of CASOS) {
  const obtido = atrasoDoEmprestimo(parcelas, dia);
  const ok = obtido.vencidas === espera.vencidas
    && Math.abs(obtido.valorVencido - espera.valorVencido) < 0.005
    && obtido.vencimentoMaisAntigo === espera.vencimentoMaisAntigo;
  if (!ok) falhas += 1;
  console.log(`  ${ok ? 'ok     ' : 'FALHOU '} ${nome}` +
    (ok ? '' : `\n          esperado ${JSON.stringify(espera)}\n          obtido   ${JSON.stringify(obtido)}`));
}

// B. o saldo efetivo fecha com o saldo do emprestimo: soma das abertas - credito
console.log('\nB. soma do saldo efetivo = abertas - credito');
for (const [nome, parcelas] of CASOS) {
  const ef = saldoEfetivoParcelas(parcelas);
  const soma = [...ef.values()].reduce((s, v) => s + v, 0);
  const n = v => Number(v || 0);
  const abertas = parcelas.filter(p => p.status !== 'PAGO' && p.status !== 'CANCELADO' && n(p.valor_saldo) > 0)
    .reduce((s, p) => s + n(p.valor_saldo), 0);
  const credito = parcelas.reduce((s, p) => s + Math.max(0, n(p.saldo_excedente)), 0);
  const esperado = Math.max(0, abertas - credito);
  const ok = Math.abs(soma - esperado) < 0.005;
  if (!ok) falhas += 1;
  console.log(`  ${ok ? 'ok     ' : 'FALHOU '} ${nome} (${soma} = ${esperado})`);
}

if (falhas > 0) {
  console.log(`\nREPROVADO -- ${falhas} caso(s).\n`);
  process.exit(1);
}
console.log('\nAPROVADO.\n');
