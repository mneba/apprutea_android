// ============================================================
// creditoEmTela — a régua do crédito para quem NÃO o vê
//
// `rotas.trabalha_credito = false` (ver hooks/useTrabalhaCredito) esconde a
// palavra crédito. O crédito continua existindo igual: o pago a mais fica em
// `saldo_excedente` e é consumido no FIM do empréstimo — a última parcela sai
// cobrando menos, como o "Pagar várias" e a quitação sempre fizeram.
//
// Então o que a tela mostra no lugar dele é uma CONTAGEM: quantas parcelas o
// dinheiro já entregue equivale. Pagou 150 em parcelas de 100: "1,5 pagas".
//
// Pura de propósito (sem react-native): dá para compilar e chamar.
// ============================================================

/**
 * Parcelas pagas em EQUIVALENTE: (total − saldo) ÷ valor da parcela.
 *
 * `saldo` é `emprestimos.valor_saldo`, que JÁ é líquido de crédito — por isso
 * o pago a mais entra aqui sem conta nenhuma a mais. Não subtraia o crédito
 * de novo (CLAUDE.md, "`valor_saldo` vem líquido de crédito").
 *
 * Arredonda para BAIXO na primeira casa: a tela nunca diz que foi pago mais
 * do que foi. Com saldo em aberto, nunca chega ao total.
 *
 * Devolve null sem valor de parcela ou de total (não há o que dividir).
 *
 * `valores` (06/12/2026): o valor de CADA parcela, na ordem. Depois de uma
 * alteração com parcela paga elas diferem — as que ficaram guardam o valor
 * antigo, as recriadas o novo —, e dividir por um valor só erra: 10 × 24 +
 * 4 × 70 com 240 pagos dava "6,4 de 14" (240 ÷ 37,14). Com `valores` a conta
 * anda parcela a parcela e dá 10. Quem tem as parcelas à mão passa.
 */
export function parcelasPagasEquivalentes(
  valorTotal: number,
  saldo: number,
  valorParcela: number,
  parcelasTotal?: number,
  valores?: number[],
): number | null {
  const temValores = !!valores && valores.some(v => v > 0);
  if ((!(valorParcela > 0) && !temValores) || !(valorTotal > 0)) return null;
  const pago = Math.max(valorTotal - Math.max(saldo || 0, 0), 0);
  let n: number;
  if (temValores) {
    // Saldo zerado: Infinity, senão o centavo de diferença entre valor_total
    // e a soma das parcelas deixa a última "quase cheia".
    const f = preenchimentoParcelas(valores!, (saldo || 0) > 0.009 ? pago : Infinity)
      .reduce((s, x) => s + x, 0);
    n = Math.floor(f * 10 + 1e-6) / 10;
  } else {
    n = Math.floor((pago / valorParcela) * 10 + 1e-6) / 10;
  }
  if (parcelasTotal != null && parcelasTotal > 0) {
    if (n > parcelasTotal) n = parcelasTotal;
    // Saldo em aberto não pode virar "24 de 24".
    if ((saldo || 0) > 0.009 && n >= parcelasTotal) n = Math.round((parcelasTotal - 0.1) * 10) / 10;
  }
  return n;
}

/**
 * As parcelas têm UM valor só? Depois de uma alteração com parcela paga, as
 * que ficaram guardam o valor antigo e as recriadas o novo (06/12/2026), e
 * "14 × 70" deixa de fechar no total (são 10 × 24 + 4 × 70 = 520). Aí a tela
 * diz "14 parcelas · pendentes de 70".
 *
 * Tolerância: o arredondamento da última parcela e de `valor_total` (até 0,39
 * medido) — 1% do total, no mínimo 1,00. Sem dado, responde que sim (a tela
 * fica como sempre foi).
 */
export function parcelaDeValorUnico(numero: number, valorParcela: number, valorTotal: number): boolean {
  if (!(numero > 0) || !(valorParcela > 0) || !(valorTotal > 0)) return true;
  return Math.abs(numero * valorParcela - valorTotal) <= Math.max(1, valorTotal * 0.01);
}

/** Quantas faltam, na mesma régua: total − pagas, uma casa. */
export function parcelasRestantesEquivalentes(parcelasTotal: number, pagas: number): number {
  return Math.max(Math.round((parcelasTotal - pagas) * 10) / 10, 0);
}

/** 1.5 → "1,5"; 2 → "2". Sem Intl (ver formato.ts). */
export function fracaoBr(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1).replace('.', ',');
}

/**
 * Quanto de cada parcela o dinheiro já entregue cobre, EM ORDEM: 1 = cheia,
 * 0,5 = metade, 0 = nada. É o desenho do "1,5 de 24": pagou 150 em parcelas
 * de 100 → [1, 0.5, 0, 0, ...].
 *
 * `pago` é `valor_total − valor_saldo` (o saldo já é líquido de crédito). Com
 * saldo zerado, passe `Infinity`: `valor_total` difere da soma das parcelas
 * por centavos em alguns empréstimos, e a última não pode sair "quase cheia".
 *
 * É visual de propósito: a parcela 2 aparece meio paga mesmo que, no banco, o
 * excedente esteja guardado na 1 — e é isso que se quer mostrar.
 */
export function preenchimentoParcelas(valores: number[], pago: number): number[] {
  let resto = Math.max(pago || 0, 0);
  return valores.map(v => {
    if (!(v > 0)) return 0;
    const f = Math.min(Math.max(resto / v, 0), 1);
    resto -= v;
    return f > 0.995 ? 1 : f;
  });
}
