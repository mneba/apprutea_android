// ============================================================
// documento — CPF/CNPJ no Brasil e formato na Colômbia (app)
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

// ============================================================
// Colômbia (19/12/2026) — por FORMATO: a cédula não tem dígito
// verificador. Repete `fn_documento_co_msg` / `fn_documento_erro` do banco
// (sql/2026-12-19_documento_colombia.sql). Decisão do Mauricio: Colômbia por
// formato, com documento estrangeiro livre; Peru e outros seguem livres.
//   pessoa: só números -> 6 a 10 dígitos, ou CPF válido (11);
//           com letra  -> estrangeiro: 6+ letras/números e algum número;
//           tudo igual ("1111111", "xxxx") -> inválido.
//   empresa (NIT): 9 dígitos, ou 9 + dígito verificador da DIAN.
// ============================================================

export type PaisDocumento = 'BR' | 'CO' | null;
export type TipoDocumento = 'PESSOA' | 'EMPRESA';
type IdiomaDoc = 'pt-BR' | 'es';

/** O país da empresa, pelo fuso dela (empresas.timezone). */
export function paisDoFuso(tz: string | null | undefined): PaisDocumento {
  if (fusoNoBrasil(tz)) return 'BR';
  if (String(tz || '') === 'America/Bogota') return 'CO';
  return null;
}

const MSG_CO = {
  'pt-BR': {
    invalido: 'Documento inválido',
    cedula: 'Documento inválido: a cédula tem de 6 a 10 dígitos',
    estrangeiro: 'Documento estrangeiro inválido: pelo menos 6 letras e números, com algum número',
    nitLetra: 'NIT inválido: use só números',
    nit: 'NIT inválido',
    nitDv: 'NIT inválido: dígito verificador não confere',
    nitTam: 'NIT inválido: 9 dígitos, ou 9 mais o dígito verificador',
  },
  es: {
    invalido: 'Documento inválido',
    cedula: 'Documento inválido: la cédula debe tener de 6 a 10 dígitos',
    estrangeiro: 'Documento extranjero inválido: al menos 6 letras y números, con algún número',
    nitLetra: 'NIT inválido: use solo números',
    nit: 'NIT inválido',
    nitDv: 'NIT inválido: el dígito de verificación no coincide',
    nitTam: 'NIT inválido: 9 dígitos, o 9 más el dígito de verificación',
  },
};

/** A conta da Colômbia, sem olhar país. null = válido. */
export function mensagemDocumentoCo(doc: string, tipo: TipoDocumento = 'PESSOA', idioma: IdiomaDoc = 'pt-BR'): string | null {
  const m = MSG_CO[idioma] || MSG_CO['pt-BR'];
  let n = normal(String(doc || ''));

  if (tipo === 'EMPRESA') {
    if (n.startsWith('NIT')) n = n.slice(3);
    if (!/^\d+$/.test(n)) return m.nitLetra;
    if (/^(\d)\1+$/.test(n)) return m.nit;
    if (n.length === 9) return null;
    if (n.length === 10) {
      const pesos = [41, 37, 29, 23, 19, 17, 13, 7, 3];
      let s = 0;
      pesos.forEach((p, i) => { s += Number(n[i]) * p; });
      let r = s % 11;
      r = r < 2 ? r : 11 - r;
      return r === Number(n[9]) ? null : m.nitDv;
    }
    return m.nitTam;
  }

  if (n !== '' && /^(.)\1*$/.test(n)) return m.invalido;
  if (/^\d+$/.test(n)) {
    if (n.length >= 6 && n.length <= 10) return null;
    if (n.length === 11 && mensagemDocumentoBr(n) === null) return null; // CPF
    return m.cedula;
  }
  if (n.length >= 6 && /\d/.test(n)) return null; // estrangeiro
  return m.estrangeiro;
}

/**
 * A régua da tela, por país. null = pode gravar. Não confere: vazio, `SD-`
 * do sistema, documento que não mudou (`antigo`) e país sem régua.
 */
export function erroDocumento(
  novo: string | null | undefined,
  pais: PaisDocumento,
  antigo?: string | null,
  tipo: TipoDocumento = 'PESSOA',
  idioma: IdiomaDoc = 'pt-BR',
): string | null {
  const n = String(novo || '').trim();
  if (!n) return null;
  if (n.toUpperCase().startsWith('SD-')) return null;
  if (antigo != null && normal(n) === normal(String(antigo))) return null;
  if (pais === 'BR') return mensagemDocumentoBr(n);
  if (pais === 'CO') return mensagemDocumentoCo(n, tipo, idioma);
  return null;
}
