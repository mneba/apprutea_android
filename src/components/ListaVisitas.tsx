// ============================================================
// ListaVisitas — a lista "Parcelas por visita" (app), 04/12/2026
//
// Placar (Completas / Parciais / Não pagas) e uma linha por visita, ou por
// dia em que entrou dinheiro. Usada pela tela de Parcelas e pela aba
// Empréstimos do cliente. Espelho de apprutea/src/components/emprestimos/
// ListaVisitas.tsx; a régua dos dois é utils/visitas.ts.
//
// No modo visita nenhum texto diz QUAL parcela: o pagamento cai na mais
// antiga em aberto, não na "da visita". Ver CLAUDE.md, "Parcelas por visita".
//
// Linha com dinheiro: o rótulo do meio CEDE largura (flexShrink: 1) e o valor
// fica rígido. Ver "No mobile, linha que não cede largura CORTA o número".
// ============================================================

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from './texto';
import { buscarVisitas } from '../services/visitas';
import { diaMes, data, numeroBr, paraData } from '../utils/formato';
import { fracaoBr } from '../utils/creditoEmTela';
import { abreVisita, legendaLinha, resumoVisitas, type LinhaVisita, type TipoVisita } from '../utils/visitas';

const TX = {
  'pt-BR': {
    completas: 'Completas', parciais: 'Parciais', naoPagas: 'Não pagas',
    visitas: (n: number) => `${n} visita${n === 1 ? '' : 's'}`,
    hojeAberto: ' · a de hoje ainda em aberto',
    tipo: { COMPLETA: 'Completa', PARCIAL: 'Parcial', NAO_PAGO: 'Não pago', HOJE: 'Hoje', IMPORTADO: 'Importado' } as Record<TipoVisita, string>,
    importado: (n: number) => `${n} pagamento${n === 1 ? '' : 's'} do sistema anterior, sem registro de visita`,
    ate: 'até',
    visitaDe: (d: string) => `visita de ${d}`,
    adiantado: (d: string) => `adiantado · visita de ${d}`,
    parcelas: (n: string) => `${n} parcelas`,
    faltou: (v: string) => `faltou ${v}`,
    usouCredito: (v: string) => `usou crédito ${v}`,
    adiantamento: (v: string) => `adiantamento ${v}`,
    recebimentos: (n: number) => `${n} recebimentos`,
    estornado: 'estornado',
    vazio: 'Nenhuma visita ainda.',
    erro: 'Não foi possível carregar as visitas.',
    tentar: 'Tentar de novo',
    pagar: 'Pagar',
    dias: ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'],
  },
  es: {
    completas: 'Completas', parciais: 'Parciales', naoPagas: 'No pagadas',
    visitas: (n: number) => `${n} visita${n === 1 ? '' : 's'}`,
    hojeAberto: ' · la de hoy aún abierta',
    tipo: { COMPLETA: 'Completa', PARCIAL: 'Parcial', NAO_PAGO: 'No pagó', HOJE: 'Hoy', IMPORTADO: 'Importado' } as Record<TipoVisita, string>,
    importado: (n: number) => `${n} pago${n === 1 ? '' : 's'} del sistema anterior, sin registro de visita`,
    ate: 'hasta',
    visitaDe: (d: string) => `visita del ${d}`,
    adiantado: (d: string) => `adelantado · visita del ${d}`,
    parcelas: (n: string) => `${n} cuotas`,
    faltou: (v: string) => `faltó ${v}`,
    usouCredito: (v: string) => `usó crédito ${v}`,
    adiantamento: (v: string) => `adelanto ${v}`,
    recebimentos: (n: number) => `${n} cobros`,
    estornado: 'reversado',
    vazio: 'Ninguna visita todavía.',
    erro: 'No se pudieron cargar las visitas.',
    tentar: 'Intentar de nuevo',
    pagar: 'Pagar',
    dias: ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'],
  },
};

const PILULA: Record<TipoVisita, [string, string]> = {
  COMPLETA: ['#D1FAE5', '#059669'],
  PARCIAL: ['#FEF3C7', '#D97706'],
  NAO_PAGO: ['#FEE2E2', '#DC2626'],
  HOJE: ['#E5E7EB', '#6B7280'],
  IMPORTADO: ['#E5E7EB', '#6B7280'],
};
const FUNDO: Record<TipoVisita, string> = {
  COMPLETA: '#ECFDF5', PARCIAL: '#FFFBEB', NAO_PAGO: '#FEF2F2', HOJE: '#FFFFFF', IMPORTADO: '#F9FAFB',
};

export default function ListaVisitas({
  emprestimoId, valorParcela, mostrarCredito, lang = 'pt-BR', chave, onPagar,
}: {
  emprestimoId: string;
  valorParcela: number;
  /** Rota com "Trabalha com crédito": crédito usado com o nome. Sem ele, "adiantamento". */
  mostrarCredito: boolean;
  lang?: 'pt-BR' | 'es';
  /** Muda quando o dia muda (pagamento, estorno): recarrega a lista. */
  chave?: string;
  /** Quando há o que receber: o botão Pagar vai na visita de hoje, ou no topo. */
  onPagar?: () => void;
}) {
  const tx = TX[lang] || TX['pt-BR'];
  const [linhas, setLinhas] = useState<LinhaVisita[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setFalhou(false);
    const r = await buscarVisitas(emprestimoId);
    if (r) setLinhas(r); else setFalhou(true);
    setCarregando(false);
  }, [emprestimoId]);

  useEffect(() => { void carregar(); }, [carregar, chave]);

  if (carregando && !linhas) {
    return <ActivityIndicator size="small" color="#2563EB" style={{ marginVertical: 24 }} />;
  }
  if (falhou || !linhas) {
    return (
      <View style={S.erro}>
        <Text style={S.erroTx}>{tx.erro}</Text>
        <TouchableOpacity style={S.btn} onPress={() => void carregar()}>
          <Text style={S.btnTx}>{tx.tentar}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const r = resumoVisitas(linhas);
  const dia = (iso: string) => {
    const d = paraData(iso);
    return `${diaMes(iso)} ${d ? tx.dias[d.getDay()] : ''}`;
  };
  const temHoje = linhas.some(l => l.tipo === 'HOJE');

  return (
    <View style={S.caixa}>
      {/* Placar: visitas, não parcelas. Hoje sem pagamento não é falta. */}
      <View style={S.placar}>
        <View style={S.placarCel}>
          <Text style={[S.placarNum, { color: '#059669' }]}>{r.completas}</Text>
          <Text style={S.placarRot}>{tx.completas}</Text>
        </View>
        <View style={[S.placarCel, S.placarBorda]}>
          <Text style={[S.placarNum, { color: '#D97706' }]}>{r.parciais}</Text>
          <Text style={S.placarRot}>{tx.parciais}</Text>
        </View>
        <View style={[S.placarCel, S.placarBorda]}>
          <Text style={[S.placarNum, { color: '#DC2626' }]}>{r.naoPagas}</Text>
          <Text style={S.placarRot}>{tx.naoPagas}</Text>
        </View>
      </View>
      <Text style={S.contagem}>{tx.visitas(r.visitas)}{r.hojeAberto ? tx.hojeAberto : ''}</Text>

      {!!onPagar && !temHoje && (
        <TouchableOpacity style={[S.btnPagar, S.btnPagarTopo]} onPress={onPagar}>
          <Text style={S.btnPagarTx}>$ {tx.pagar}</Text>
        </TouchableOpacity>
      )}

      {linhas.length === 0 ? (
        <Text style={S.vazio}>{tx.vazio}</Text>
      ) : (
        <View style={S.lista}>
          {linhas.map((l, i) => {
            const leg = legendaLinha(l, linhas, valorParcela);
            const partes: string[] = [];
            if (l.tipo === 'IMPORTADO') partes.push(tx.importado(l.recebimentos));
            if (leg.adiantado && leg.visitaDe) partes.push(tx.adiantado(diaMes(leg.visitaDe)));
            else if (leg.visitaDe) partes.push(tx.visitaDe(diaMes(leg.visitaDe)));
            if (leg.parcelasEquiv != null) partes.push(tx.parcelas(fracaoBr(leg.parcelasEquiv)));
            if (leg.falta != null) partes.push(tx.faltou(numeroBr(leg.falta)));
            if (leg.credito != null) {
              partes.push(mostrarCredito ? tx.usouCredito(numeroBr(leg.credito)) : tx.adiantamento(numeroBr(leg.credito)));
            }
            if (leg.recebimentos != null) partes.push(tx.recebimentos(leg.recebimentos));
            const abre = abreVisita(linhas, i);
            const [pBg, pCor] = PILULA[l.tipo];
            const pagarAqui = !!onPagar && l.tipo === 'HOJE';
            return (
              <View
                key={`${l.visita ?? 'imp'}-${l.data}-${i}`}
                style={[S.linha, i > 0 && S.linhaBorda, { backgroundColor: FUNDO[l.tipo] }]}
              >
                <View style={[S.circ, abre && { backgroundColor: pBg }]}>
                  {abre && <Text style={[S.circTx, { color: pCor }]}>{l.visita ?? '—'}</Text>}
                </View>
                <View style={S.meio}>
                  <Text style={S.dataTx}>
                    {l.tipo === 'IMPORTADO' ? `${tx.ate} ${data(l.data)}` : dia(l.data)}
                  </Text>
                  {partes.length > 0 && <Text style={S.leg}>{partes.join(' · ')}</Text>}
                  {leg.estornado != null && (
                    <Text style={S.leg}>
                      <Text style={S.riscado}>{numeroBr(leg.estornado)}</Text> {tx.estornado}
                    </Text>
                  )}
                </View>
                <Text style={[S.valor, l.tipo === 'NAO_PAGO' && S.valorZero]}>{numeroBr(l.dinheiro)}</Text>
                {pagarAqui ? (
                  <TouchableOpacity style={S.btnPagar} onPress={onPagar}>
                    <Text style={S.btnPagarTx}>$ {tx.pagar}</Text>
                  </TouchableOpacity>
                ) : (
                  <View style={[S.pill, { backgroundColor: pBg }]}>
                    <Text style={[S.pillTx, { color: pCor }]}>{tx.tipo[l.tipo]}</Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const S = StyleSheet.create({
  caixa: { gap: 8 },
  placar: { flexDirection: 'row', borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, overflow: 'hidden', backgroundColor: '#fff' },
  placarCel: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  placarBorda: { borderLeftWidth: 1, borderLeftColor: '#E5E7EB' },
  placarNum: { fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  placarRot: { fontSize: 10, color: '#6B7280', fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase', flexShrink: 1 },
  contagem: { fontSize: 11, color: '#6B7280' },

  lista: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 10, overflow: 'hidden' },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 10 },
  linhaBorda: { borderTopWidth: 1, borderTopColor: '#E5E7EB' },
  circ: { width: 26, height: 26, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  circTx: { fontSize: 11, fontWeight: '700' },
  meio: { flex: 1, flexShrink: 1, minWidth: 0 },
  dataTx: { fontSize: 13, color: '#111827', flexShrink: 1 },
  leg: { fontSize: 11, color: '#6B7280', flexShrink: 1 },
  riscado: { textDecorationLine: 'line-through', color: '#9CA3AF' },
  valor: { fontSize: 13, color: '#111827', fontVariant: ['tabular-nums'] },
  valorZero: { color: '#DC2626', fontWeight: '700' },
  pill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  pillTx: { fontSize: 10, fontWeight: '700' },

  btnPagar: { backgroundColor: '#059669', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  btnPagarTopo: { alignSelf: 'flex-end' },
  btnPagarTx: { fontSize: 12, fontWeight: '700', color: '#fff' },

  vazio: { textAlign: 'center', color: '#9CA3AF', marginVertical: 20 },
  erro: { alignItems: 'center', gap: 8, paddingVertical: 16 },
  erroTx: { fontSize: 13, color: '#4B5563', textAlign: 'center' },
  btn: { borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#fff' },
  btnTx: { fontSize: 13, color: '#374151', fontWeight: '600' },
});
