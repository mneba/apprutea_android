// ============================================================
// documento — CPF e CNPJ no Brasil (app)
//
// CÓPIA em apprutea/src/utils/documento.ts (web). Mudou aqui, muda lá. E as
// duas repetem `fn_documento_br_msg` / `fn_documento_br_erro` do banco
// (sql/2026-12-06_cpf_cnpj_validado.sql), que é quem garante: a tela só
// avisa antes de gravar.
//
// Regra do Mauricio (06/12/2026): só no Brasil (pelo FUSO da empresa), em
// todo cadastro de pessoa, e só o que for digitado ou alterado — documento
// antigo inválido não trava a edição de outro campo. 11 dígitos é CPF, 14 é
// CNPJ. A importação SmartPay fica de fora.
//
// Pura de propósito: dá para compilar e chamar (scripts/conferir-documento.mjs).
// ============================================================

const FUSOS_BRASIL = [
  'America/Sao_Paulo', 'America/Fortaleza', 'America/Recife', 'America/Manaus', 'America/Boa_Vista',
];

/** A empresa é do Brasil? Pelo fuso dela (empresas.timezone). */
export function fusoNoBrasil(tz: string | null | undefined): boolean {
  return FUSOS_BRASIL.includes(String(tz || ''));
}

/** A conta, sem olhar país. null = válido. */
export function mensagemDocumentoBr(doc: string): string | null {
  const bruto = String(doc || '');
  if (bruto.replace(/[0-9./\s-]/g, '') !== '') {
    return 'Documento inválido: use só números (CPF com 11 dígitos, CNPJ com 14)';
  }
  const d = bruto.replace(/\D/g, '');
  const dig = (i: number) => Number(d[i]);

  if (d.length === 11) {
    if (/^(\d)\1{10}$/.test(d)) return 'CPF inválido';
    let s = 0;
    for (let i = 0; i < 9; i++) s += dig(i) * (10 - i);
    let r = (s * 10) % 11; if (r === 10) r = 0;
    if (r !== dig(9)) return 'CPF inválido';
    s = 0;
    for (let i = 0; i < 10; i++) s += dig(i) * (11 - i);
    r = (s * 10) % 11; if (r === 10) r = 0;
    if (r !== dig(10)) return 'CPF inválido';
    return null;
  }

  if (d.length === 14) {
    if (/^(\d)\1{13}$/.test(d)) return 'CNPJ inválido';
    const conta = (pesos: number[]) => {
      let s = 0;
      pesos.forEach((p, i) => { s += dig(i) * p; });
      const r = s % 11;
      return r < 2 ? 0 : 11 - r;
    };
    if (conta([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) !== dig(12)) return 'CNPJ inválido';
    if (conta([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) !== dig(13)) return 'CNPJ inválido';
    return null;
  }

  return 'Documento inválido: CPF tem 11 dígitos e CNPJ tem 14';
}

const normal = (s: string) => s.trim().replace(/[^0-9A-Za-z]/g, '').toUpperCase();

/**
 * A régua da tela. null = pode gravar. Não confere: vazio, `SD-` do sistema,
 * fora do Brasil, e documento que não mudou (`antigo`).
 */
export function erroDocumentoBr(novo: string | null | undefined, brasil: boolean, antigo?: string | null): string | null {
  const n = String(novo || '').trim();
  if (!n) return null;
  if (n.toUpperCase().startsWith('SD-')) return null;
  if (!brasil) return null;
  if (antigo != null && normal(n) === normal(String(antigo))) return null;
  return mensagemDocumentoBr(n);
}
