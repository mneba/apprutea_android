// ============================================================
// useTrabalhaCredito — o parâmetro de TELA da rota
//
// `rotas.trabalha_credito` NÃO muda regra nenhuma: o crédito existe e funciona
// igual em toda rota (fica em `saldo_excedente` da parcela, e
// `emprestimos.valor_saldo` já vem líquido dele). O parâmetro só decide se o
// vendedor VÊ a palavra crédito, ou se o pago a mais aparece como fração de
// parcela. Ver sql/2026-11-18_rota_trabalha_credito.sql.
//
// Lido por rota_id a cada montagem (com cache curto), e não no login: a sessão
// do vendedor fica guardada no aparelho e ele não refaz login, então um valor
// gravado no login nunca veria a troca feita no web.
//
// ⚠ Falha de leitura (inclusive a coluna ainda não existir) devolve `true` —
// mostrar o crédito como hoje. Esconder por engano faria o vendedor cobrar sem
// saber que o cliente tem dinheiro adiantado.
// ============================================================

import { useEffect, useState } from 'react';
import { supabase } from '../services/supabase';
import { useAuth } from '../contexts/AuthContext';

const TTL_MS = 60_000;

/** Os dois parâmetros de TELA da rota, lidos juntos e com o mesmo cache. */
interface ParametrosTela { credito: boolean; visita: boolean }
// Falha cai no padrão: crédito à mostra, e lista por PARCELA (a tela de antes
// de 04/12/2026).
const PADRAO: ParametrosTela = { credito: true, visita: false };
const cache = new Map<string, { valor: ParametrosTela; em: number }>();

async function lerParametros(rotaId: string): Promise<ParametrosTela> {
  const { data, error } = await supabase
    .from('rotas')
    .select('trabalha_credito, parcelas_por_visita')
    .eq('id', rotaId)
    .single();
  if (!error && data) {
    const d = data as { trabalha_credito?: boolean; parcelas_por_visita?: boolean };
    return { credito: d.trabalha_credito !== false, visita: d.parcelas_por_visita === true };
  }
  // Banco sem a coluna parcelas_por_visita (SQL ainda não aplicado): lê só o
  // crédito, para a falha de uma não apagar a outra.
  const r = await supabase.from('rotas').select('trabalha_credito').eq('id', rotaId).single();
  if (!r.error && r.data) return { credito: (r.data as any).trabalha_credito !== false, visita: false };
  return PADRAO;
}

function useParametrosTela(): ParametrosTela {
  const { vendedor } = useAuth();
  const rotaId = vendedor?.rota_id ?? null;
  const emCache = rotaId ? cache.get(rotaId) : undefined;
  const [valor, setValor] = useState<ParametrosTela>(emCache?.valor ?? PADRAO);

  useEffect(() => {
    if (!rotaId) return;
    const c = cache.get(rotaId);
    if (c && Date.now() - c.em < TTL_MS) {
      setValor(c.valor);
      return;
    }
    let vivo = true;
    lerParametros(rotaId).then(
      v => {
        cache.set(rotaId, { valor: v, em: Date.now() });
        if (vivo) setValor(v);
      },
      () => { if (vivo) setValor(PADRAO); },
    );
    return () => { vivo = false; };
  }, [rotaId]);

  return valor;
}

export function useTrabalhaCredito(): boolean {
  return useParametrosTela().credito;
}

/**
 * `rotas.parcelas_por_visita` (04/12/2026): a lista do empréstimo mostra uma
 * linha por VISITA em vez de uma por parcela, e nenhum texto diz QUAL parcela.
 * Só tela; o pagamento continua linear. Falha de leitura devolve `false`.
 */
export function useParcelasPorVisita(): boolean {
  return useParametrosTela().visita;
}
