// ============================================================
// visitas — a régua da lista "Parcelas por visita" (app)
//
// CÓPIA em apprutea/src/utils/visitas.ts (web). Mudou aqui, muda lá.
//
// As linhas vêm prontas de `fn_visitas_emprestimo` (sql/2026-12-04_
// parcelas_por_visita.sql): uma por visita, ou uma por DIA em que entrou
// dinheiro, ligada à visita mais próxima. O tipo é da VISITA e vem repetido
// nas linhas dela. Aqui só se conta o placar e se monta a legenda.
//
// Pura de propósito: dá para compilar e chamar.
// ============================================================

export type TipoVisita = 'COMPLETA' | 'PARCIAL' | 'NAO_PAGO' | 'HOJE' | 'IMPORTADO';

export interface LinhaVisita {
  /** Número da visita. null na linha IMPORTADO. */
  visita: number | null;
  /** Dia da visita (YYYY-MM-DD). null na linha IMPORTADO. */
  dataVisita: string | null;
  /** Dia em que o dinheiro entrou; igual à visita quando não entrou. */
  data: string;
  tipo: TipoVisita;
  dinheiro: number;
  /** Crédito usado naquele dia. */
  credito: number;
  /** Desfeito naquele dia; fora de toda conta. */
  estornado: number;
  /** Toques em Pagar no dia (na IMPORTADO: quantos pagamentos importados). */
  recebimentos: number;
  /** Visita que ainda não chegou, paga adiantado. Fora do placar. */
  futura: boolean;
  /** A parcela contra a qual a visita foi medida (06/12/2026): a que vencia
   *  nela. Depois de uma alteração as parcelas diferem, e a legenda "faltou"
   *  não pode usar um valor só. null na IMPORTADO e em banco antigo. */
  valorParcela: number | null;
}

const num = (v: unknown) => Number(v || 0);

export function linhaDeRpc(r: Record<string, unknown>): LinhaVisita {
  return {
    visita: r.out_visita == null ? null : Number(r.out_visita),
    dataVisita: (r.out_data_visita as string | null) ?? null,
    data: String(r.out_data ?? ''),
    tipo: String(r.out_tipo) as TipoVisita,
    dinheiro: num(r.out_dinheiro),
    credito: num(r.out_credito),
    estornado: num(r.out_estornado),
    recebimentos: num(r.out_recebimentos),
    futura: !!r.out_futura,
    valorParcela: r.out_valor_parcela == null ? null : Number(r.out_valor_parcela),
  };
}

export interface ResumoVisitas {
  visitas: number;
  completas: number;
  parciais: number;
  naoPagas: number;
  /** A visita de hoje está aberta e sem pagamento: não é falta até o dia fechar. */
  hojeAberto: boolean;
}

/**
 * O placar conta VISITAS, não linhas: uma visita com dois dias de dinheiro é
 * uma só. Ficam fora a linha IMPORTADO e a de hoje sem pagamento (não é falta
 * ainda). A visita futura entra: ela só vem na lista quando já tem dinheiro
 * (pago adiantado), e deixá-la fora dava "0 visitas" ao lado de uma linha
 * Completa (04/12/2026, renovação paga no próprio dia).
 */
export function resumoVisitas(linhas: LinhaVisita[]): ResumoVisitas {
  const porVisita = new Map<number, TipoVisita>();
  let hojeAberto = false;
  for (const l of linhas) {
    if (l.visita == null) continue;
    if (l.tipo === 'HOJE') { hojeAberto = true; continue; }
    porVisita.set(l.visita, l.tipo);
  }
  const r: ResumoVisitas = { visitas: 0, completas: 0, parciais: 0, naoPagas: 0, hojeAberto };
  porVisita.forEach(t => {
    r.visitas++;
    if (t === 'COMPLETA') r.completas++;
    else if (t === 'PARCIAL') r.parciais++;
    else if (t === 'NAO_PAGO') r.naoPagas++;
  });
  return r;
}

export interface LegendaVisita {
  /** O dinheiro do dia passou de uma parcela: quantas ele equivale (1 casa, para baixo). */
  parcelasEquiv?: number;
  /** Visita parcial: quanto faltou para a parcela. Só na última linha da visita. */
  falta?: number;
  /** Crédito usado no dia (rota sem crédito à vista chama de adiantamento). */
  credito?: number;
  recebimentos?: number;
  estornado?: number;
  /** O dinheiro entrou em outro dia: a visita a que ele pertence. */
  visitaDe?: string;
  /** Pago antes de a visita chegar. */
  adiantado?: boolean;
}

export function legendaLinha(linha: LinhaVisita, todas: LinhaVisita[], valorParcela: number): LegendaVisita {
  const leg: LegendaVisita = {};
  if (linha.tipo === 'IMPORTADO') return leg;
  // A parcela da própria visita, quando o banco a manda; senão a do empréstimo.
  const vp = num(linha.valorParcela) || num(valorParcela);
  if (vp > 0 && linha.dinheiro > vp + 0.005) {
    leg.parcelasEquiv = Math.floor((linha.dinheiro / vp) * 10 + 1e-6) / 10;
  }
  if (linha.tipo === 'PARCIAL' && vp > 0) {
    const daVisita = todas.filter(l => l.visita === linha.visita);
    if (daVisita[daVisita.length - 1] === linha) {
      const total = daVisita.reduce((s, l) => s + l.dinheiro + l.credito, 0);
      const f = Math.round((vp - total) * 100) / 100;
      if (f > 0) leg.falta = f;
    }
  }
  if (linha.credito > 0.005) leg.credito = linha.credito;
  if (linha.recebimentos > 1) leg.recebimentos = linha.recebimentos;
  if (linha.estornado > 0.005) leg.estornado = linha.estornado;
  if (linha.dataVisita && linha.data !== linha.dataVisita) leg.visitaDe = linha.dataVisita;
  if (linha.futura) leg.adiantado = true;
  return leg;
}

/** A linha abre uma visita nova (a de cima é de outra visita): mostra o número. */
export function abreVisita(linhas: LinhaVisita[], i: number): boolean {
  return i === 0 || linhas[i - 1].visita !== linhas[i].visita;
}
