// Atraso com o crédito parado abatido (30/11/2026).
//
// Espelho, no app, de `fn_parcelas_saldo_efetivo` / `fn_atraso_emprestimo`
// (sql/2026-11-30_atraso_abate_credito.sql). Mudou num, muda no outro.
//
// O pago a mais fica parado como `saldo_excedente` na parcela que o recebeu
// e só é consumido no FIM do empréstimo (regra de 18/11). Sem esta régua, a
// parcela seguinte continua com saldo e aparece ATRASADA mesmo com o cliente
// tendo pago tudo o que venceu — caso Adilson Rodrigo (16.1 Fortuna): 600
// pagos, 600 vencidos, e a tela dizendo atraso.
//
// A regra: o crédito cobre as parcelas em aberto MAIS ANTIGAS primeiro
// (vencimento, número). Parcela vencida só é atraso se sobrar saldo depois
// disso. A parcela que vence no próprio dia NÃO muda nada aqui: atraso é `<`.
//
// ⚠ As parcelas passadas têm de ser TODAS as do empréstimo, inclusive as
// pagas: o crédito mora nelas. Com só as abertas, o crédito vira zero e a
// régua volta a ser a antiga, calada.
//
// Puro, sem react-native, para `scripts/conferir-atraso-credito.mjs` poder
// compilar e CHAMAR.

export interface ParcelaParaAtraso {
  /** Qualquer chave estável da parcela (id). */
  chave: string;
  numero_parcela?: number | null;
  data_vencimento?: string | null;
  status?: string | null;
  valor_saldo?: number | string | null;
  saldo_excedente?: number | string | null;
}

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};

const dia = (v: string | null | undefined): string => (v ? String(v).substring(0, 10) : '');

/**
 * Saldo de cada parcela em aberto depois de o crédito cobrir as mais antigas.
 * Parcela paga, cancelada ou sem saldo não entra no mapa.
 */
export function saldoEfetivoParcelas(parcelas: ParcelaParaAtraso[]): Map<string, number> {
  const credito = parcelas.reduce((s, p) => s + Math.max(0, num(p.saldo_excedente)), 0);
  const abertas = parcelas
    .filter(p => p.status !== 'PAGO' && p.status !== 'CANCELADO' && num(p.valor_saldo) > 0)
    .sort((a, b) => {
      const da = dia(a.data_vencimento), db = dia(b.data_vencimento);
      if (da !== db) return da < db ? -1 : 1;
      return num(a.numero_parcela) - num(b.numero_parcela);
    });
  const res = new Map<string, number>();
  let acum = 0;
  for (const p of abertas) {
    const saldo = num(p.valor_saldo);
    acum += saldo;
    const ef = Math.max(0, Math.min(saldo, acum - credito));
    res.set(p.chave, Math.round(ef * 100) / 100);
  }
  return res;
}

/** A parcela está atrasada: venceu antes do dia operacional e o crédito não a cobre. */
export function parcelaAtrasada(
  efetivo: Map<string, number>,
  p: ParcelaParaAtraso,
  dataOperacional: string,
): boolean {
  const v = dia(p.data_vencimento);
  if (!v || !dataOperacional || v >= dataOperacional) return false;
  return (efetivo.get(p.chave) || 0) > 0;
}

/** Contagem, valor e vencimento mais antigo do que está de fato atrasado. */
export function atrasoDoEmprestimo(
  parcelas: ParcelaParaAtraso[],
  dataOperacional: string,
): { vencidas: number; valorVencido: number; vencimentoMaisAntigo: string | null } {
  const ef = saldoEfetivoParcelas(parcelas);
  let vencidas = 0;
  let valorVencido = 0;
  let maisAntigo: string | null = null;
  for (const p of parcelas) {
    if (!parcelaAtrasada(ef, p, dataOperacional)) continue;
    vencidas += 1;
    valorVencido += ef.get(p.chave) || 0;
    const v = dia(p.data_vencimento);
    if (!maisAntigo || v < maisAntigo) maisAntigo = v;
  }
  return { vencidas, valorVencido: Math.round(valorVencido * 100) / 100, vencimentoMaisAntigo: maisAntigo };
}
