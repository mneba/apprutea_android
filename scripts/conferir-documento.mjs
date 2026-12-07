#!/usr/bin/env node
/**
 * Conferência do CPF/CNPJ no Brasil, RODANDO (06/12/2026).
 *
 *   cd apprutea_android && node scripts/conferir-documento.mjs
 *
 * `src/utils/documento.ts` é compilado e CHAMADO contra valores escritos À
 * MÃO, os mesmos da conferência do banco
 * (sql/2026-12-06_cpf_cnpj_validado_conferencia.sql). E a cópia do web
 * (apprutea/src/utils/documento.ts) tem de ter o MESMO código abaixo do
 * cabeçalho: se uma mudar e a outra não, reprova.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, renameSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = fileURLToPath(new URL('.', import.meta.url));
const RAIZ = join(AQUI, '..');

const saida = mkdtempSync(join(tmpdir(), 'conf-documento-'));
try {
  execFileSync(
    process.execPath,
    [
      join(RAIZ, 'node_modules', 'typescript', 'bin', 'tsc'),
      join('src', 'utils', 'documento.ts'),
      '--outDir', saida, '--target', 'es2020', '--module', 'esnext',
      '--moduleResolution', 'bundler', '--skipLibCheck',
    ],
    { cwd: RAIZ, stdio: 'pipe' }
  );
} catch (e) {
  console.log('\nREPROVADO -- src/utils/documento.ts nao compila.\n');
  console.log(String(e.stdout || e.message));
  process.exit(1);
}
renameSync(join(saida, 'documento.js'), join(saida, 'documento.mjs'));
const { mensagemDocumentoBr, erroDocumentoBr, fusoNoBrasil } =
  await import(pathToFileURL(join(saida, 'documento.mjs')).href);

const INV = 'Documento inválido: CPF tem 11 dígitos e CNPJ tem 14';
const LETRA = 'Documento inválido: use só números (CPF com 11 dígitos, CNPJ com 14)';

const CASOS = [
  ['CPF valido com mascara',  mensagemDocumentoBr('111.444.777-35'), null],
  ['CPF valido so numeros',   mensagemDocumentoBr('11144477735'), null],
  ['CPF digito errado',       mensagemDocumentoBr('111.444.777-36'), 'CPF inválido'],
  ['CPF repetido',            mensagemDocumentoBr('111.111.111-11'), 'CPF inválido'],
  ['"992" (relato)',          mensagemDocumentoBr('992'), INV],
  ['CNPJ valido',             mensagemDocumentoBr('11.222.333/0001-81'), null],
  ['CNPJ digito errado',      mensagemDocumentoBr('11222333000182'), 'CNPJ inválido'],
  ['CNPJ zeros',              mensagemDocumentoBr('00000000000000'), 'CNPJ inválido'],
  ['"1" (relato)',            mensagemDocumentoBr('1'), INV],
  ['letra no meio',           mensagemDocumentoBr('1114447773X'), LETRA],
  ['20 digitos',              mensagemDocumentoBr('12345678901234567890'), INV],
  ['regua: SD- passa',        erroDocumentoBr('SD-0024100336', true), null],
  ['regua: fora do Brasil',   erroDocumentoBr('992', false), null],
  ['regua: nao mudou',        erroDocumentoBr('99.2', true, '992'), null],
  ['regua: vazio',            erroDocumentoBr('  ', true), null],
  ['regua: mudou, confere',   erroDocumentoBr('993', true, '992'), INV],
  ['fuso Manaus e Brasil',    fusoNoBrasil('America/Manaus'), true],
  ['fuso Bogota nao',         fusoNoBrasil('America/Bogota'), false],
  ['fuso vazio nao',          fusoNoBrasil(null), false],
];

let falhas = 0;
console.log('\nA. CPF/CNPJ');
for (const [nome, obtido, esperado] of CASOS) {
  const ok = obtido === esperado;
  if (!ok) falhas += 1;
  console.log(`  ${ok ? 'ok     ' : 'FALHOU '} ${nome}` + (ok ? '' : `  (esperado ${esperado}, obtido ${obtido})`));
}

console.log('\nB. copia do web igual ao app');
const web = join(RAIZ, '..', 'apprutea', 'src', 'utils', 'documento.ts');
if (!existsSync(web)) {
  console.log('  (web nao encontrado ao lado; pulado)');
} else {
  const corpo = f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('// ====')
    .slice(2).join('// ====');
  const ok = corpo(join(RAIZ, 'src', 'utils', 'documento.ts')) === corpo(web);
  if (!ok) falhas += 1;
  console.log(`  ${ok ? 'ok     ' : 'FALHOU '} codigo abaixo do cabecalho`);
}

if (falhas > 0) {
  console.log(`\nREPROVADO -- ${falhas} caso(s).\n`);
  process.exit(1);
}
console.log('\nAPROVADO.\n');
