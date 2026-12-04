import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { moeda, data, limitarCasas } from '../utils/formato';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text, TextInput } from './texto';
import { useAuth } from '../contexts/AuthContext';
import { useParcelasPorVisita } from '../hooks/useTrabalhaCredito';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface MenuPagamentoParcela {
  parcela_id: string;
  numero_parcela: number;
  valor_parcela: number;
  valor_saldo?: number;
  valor_pago?: number;
  status: string;
}

interface MenuPagamentoProps {
  visible: boolean;
  onClose: () => void;
  parcela: MenuPagamentoParcela | null;
  clienteNome: string;
  totalParcelas: number;
  saldoEmprestimo: number;
  creditoDisponivel: number;
  /** `rotas.trabalha_credito`. false: a palavra crédito some e o valor
   *  mostrado é só o dinheiro a receber. O crédito continua sendo
   *  aplicado igual — só não aparece. Ver hooks/useTrabalhaCredito. */
  mostrarCredito?: boolean;
  /**
   * A conta da quitação lida das PARCELAS, nos termos de
   * `fn_quitar_emprestimo`. Quando vem, a folha mostra o bruto de verdade e o
   * botão confirma o valor exato que a função exige. `null` enquanto carrega:
   * aí a folha deriva `saldo + crédito`, que erra por centavos em 24 dos
   * 2.603 empréstimos quitáveis da base.
   */
  quitacao?: { bruto: number; credito: number; dinheiro: number } | null;
  /** Pagamentos parciais desta parcela (data/liquidação/valor). */
  pagamentosParciais?: { valor: number; dataLiq: string | null }[];
  // Ações
  /**
   * Registra o pagamento da parcela atual.
   * `valorCredito` é o complemento que sai do crédito quando o dinheiro
   * disponível não cobre a parcela inteira — sem ele a parcela ficava
   * PARCIAL e o crédito intacto, com o empréstimo aparentando quitado.
   */
  onPagarValor: (valorEspecie: number, valorCredito: number) => void;
  onUsarCredito: () => void;
  onPagarMultiplas: () => void;
  onQuitarEmprestimo: () => void;
  /** Uma gravacao em curso: o botao vira espera e a folha para de aceitar toque. */
  processando?: boolean;
  /** `emprestimos.valor_total`, para o cenario que a folha mostra antes de gravar. */
  valorTotalEmprestimo?: number;
  t: {
    parcela: string;
    menuTitulo?: string;
    vencimentoLbl?: string;
    pagamentosParciaisLbl?: string;
    liquidacaoLbl?: string;
    pagarSaldo?: string;
    pagar1Cheia?: string;
    valorLivre?: string;
    digitarLbl?: string;
    confirmar?: string;
    usarCredito?: string;
    usarCreditoResumo?: string;
    selecionarParcelas?: string;
    saldoTotalLbl?: string;
    creditoLbl?: string;
    dinheiroLbl?: string;
    creditoLbl2?: string;
    pagarVarias?: string;
    quitarEmprestimo?: string;
    quantoPagar?: string;
    valorAcimaMax?: string;
    registrando?: string;
    // A decomposicao da quitacao. As MESMAS tres palavras que a tela de
    // confirmacao usa -- antes estavam escritas a mao nos dois lugares, e
    // divergir ali e dizer ao cobrador duas coisas sobre o mesmo dinheiro.
    parcelasAbertoLbl?: string;
    creditoClienteLbl?: string;
    aReceberLbl?: string;
    emprestimoLbl?: string;
    jaPagoLbl?: string;
    estePagamento?: string;
    novoSaldoLbl?: string;
  };
}

// ─── Helpers ────────────────────────────────────────────────────────────────

const fmt = (v: number) => moeda(v || 0);
const parseValor = (s: string) => parseFloat((s || '0').replace(/\./g, '').replace(',', '.')) || 0;

const fmtData = (d: string | null | undefined) => {
  if (!d) return '';
  if (d.length === 10 && d.includes('-')) {
    const [y, m, day] = d.split('-');
    return `${day}/${m}/${y}`;
  }
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  return data(dt);
};

// ─── Componente ─────────────────────────────────────────────────────────────

type OpcaoRadio = 'saldo' | 'cheia' | 'livre' | 'credito' | 'multiplas' | 'quitar' | null;

export default function MenuPagamento({
  visible,
  onClose,
  parcela,
  clienteNome,
  totalParcelas,
  saldoEmprestimo,
  creditoDisponivel,
  mostrarCredito = true,
  quitacao = null,
  pagamentosParciais,
  onPagarValor,
  onUsarCredito,
  onPagarMultiplas,
  onQuitarEmprestimo,
  processando = false,
  valorTotalEmprestimo = 0,
  t,
}: MenuPagamentoProps) {
  // Rota com "Parcelas por visita" (04/12/2026): o cabeçalho não diz QUAL
  // parcela. O vendedor pensa na visita de hoje e o pagamento cai na mais
  // antiga em aberto — "Parcela 3" quando ele acha que é a 4 é o engano.
  const porVisita = useParcelasPorVisita();
  const { idioma } = useAuth();
  const [opcao, setOpcao] = useState<OpcaoRadio>(null);
  const [valorLivre, setValorLivre] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  React.useEffect(() => {
    if (visible) { setOpcao(null); setValorLivre(''); setErro(null); }
  }, [visible]);

  const valorCheio = Number(parcela?.valor_parcela || 0);
  const valorSaldo = Number(parcela?.valor_saldo ?? parcela?.valor_parcela ?? 0);
  const jaPago = Number(parcela?.valor_pago || 0);
  // Parcela é parcial se já tem algo pago (mas não está quitada)
  const isParcial = jaPago > 0 && valorSaldo > 0;

  const parciais = (pagamentosParciais || []).filter(p => p.valor > 0);

  // O DINHEIRO nunca pode passar do saldo do empréstimo — que já vem líquido
  // de crédito. Quando a parcela vale mais que esse saldo, a diferença sai do
  // crédito do próprio cliente: é o que fecha a parcela em vez de deixá-la
  // PARCIAL. Ex.: parcela $36, saldo $29, crédito $79 → $29 + $7.
  const teto = (v: number) => (saldoEmprestimo > 0 && v > saldoEmprestimo) ? saldoEmprestimo : v;
  const complemento = (v: number) => Math.min(Math.max(v - teto(v), 0), creditoDisponivel);

  const valorCheioLimitado = teto(valorCheio);
  const creditoCheio = complemento(valorCheio);
  const valorSaldoLimitado = teto(valorSaldo);
  const creditoSaldo = complemento(valorSaldo);

  // ─────────────────────────────────────────────────────────────────────
  // POR QUE O CENARIO E O BOTAO MORAM AQUI
  //
  // Relatado em 11/10/2026: "a reacao do botao pagar nao esta muito boa".
  // O caminho era: escolher a opcao, aparecer um botao, toca-lo, a folha
  // DESCER e um segundo dialogo SUBIR por cima com os mesmos numeros, tocar
  // confirmar de novo — e aí o dialogo fechava antes da RPC, deixando a tela
  // parada sem sinal nenhum de que algo estava acontecendo. Duas animacoes
  // cruzadas para uma decisao, e o unico momento em que o vendedor precisava
  // de resposta era justamente o que nao tinha nenhuma.
  //
  // Agora o ciclo inteiro acontece na folha: escolher mostra o cenario,
  // confirmar vira espera no proprio botao, e a folha so fecha quando o
  // pagamento gravou.
  // ─────────────────────────────────────────────────────────────────────

  // AS TRÊS GRANDEZAS DA QUITAÇÃO, num lugar só.
  //
  // Com `quitacao` elas vêm das parcelas, iguais às da função. Sem ela, a
  // derivação antiga: `saldoEmprestimo` é `emprestimos.valor_saldo`, JÁ
  // líquido de crédito, então o bruto é `líquido + crédito` e o dinheiro é o
  // próprio líquido.
  const qBruto = quitacao ? quitacao.bruto : saldoEmprestimo + creditoDisponivel;
  const qCredito = quitacao ? quitacao.credito : creditoDisponivel;
  const qDinheiro = quitacao ? quitacao.dinheiro : saldoEmprestimo;

  const cenario = (valorEspecie: number, valorCredito: number = 0) => {
    if (!(valorTotalEmprestimo > 0)) return null;
    const jaPago = Math.max(valorTotalEmprestimo - saldoEmprestimo, 0);
    const novo = Math.max(saldoEmprestimo - valorEspecie, 0);
    return (
      <View style={S.cenario}>
        <View style={S.resumoLinha}>
          <Text style={S.resumoLbl}>{t.emprestimoLbl || 'Emprestimo'}</Text>
          <Text style={S.resumoVal}>{fmt(valorTotalEmprestimo)}</Text>
        </View>
        <View style={S.resumoLinha}>
          <Text style={S.resumoLbl}>{t.jaPagoLbl || 'Ja pago'}</Text>
          <Text style={S.resumoVal}>{fmt(jaPago)}</Text>
        </View>
        <View style={S.resumoLinha}>
          <Text style={S.resumoLbl}>{t.estePagamento || 'Este pagamento'}</Text>
          <Text style={[S.resumoVal, { fontWeight: '700' }]}>
            {fmt(valorEspecie)}{valorCredito > 0 && mostrarCredito ? ` + ${fmt(valorCredito)} ${t.creditoLbl2 || 'credito'}` : ''}
          </Text>
        </View>
        <View style={S.divider} />
        <View style={S.resumoLinha}>
          <Text style={S.novoLbl}>{t.novoSaldoLbl || 'Novo saldo'}</Text>
          <Text style={S.novoVal}>{fmt(novo)}</Text>
        </View>
      </View>
    );
  };

  const botao = (rotulo: string, aoTocar: () => void, vermelho?: boolean) => (
    <TouchableOpacity
      style={[S.btnConfirmar, vermelho && S.btnQuitar, processando && S.btnOcupado]}
      onPress={aoTocar}
      disabled={processando}
      activeOpacity={0.85}
    >
      {processando ? (
        <View style={S.btnLinha}>
          <ActivityIndicator size="small" color="#fff" />
          <Text style={S.btnConfirmarTx}>{t.registrando || 'Registrando...'}</Text>
        </View>
      ) : (
        <Text style={S.btnConfirmarTx}>{rotulo}</Text>
      )}
    </TouchableOpacity>
  );

  const confirmarValorLivre = () => {
    const v = parseValor(valorLivre);
    if (v <= 0) { setErro(t.quantoPagar || 'Informe um valor'); return; }
    if (v > saldoEmprestimo + 0.001) {
      setErro(`${t.valorAcimaMax || 'Valor acima do máximo:'} ${fmt(saldoEmprestimo)}`);
      return;
    }
    onPagarValor(v, 0);
  };

  if (!visible || !parcela) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => { if (!processando) onClose(); }}>
      <View style={S.overlay}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} disabled={processando} />
        <View style={S.folha}>
          <View style={S.handle} />

          <ScrollView>
            {/* Cabeçalho com avatar */}
            <View style={S.header}>
              <View style={S.avatar}>
                <Text style={S.avatarTx}>{(clienteNome || '?').split(' ').slice(0, 2).map(n => (n[0] || '')).join('').toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={S.cliente} numberOfLines={1}>{clienteNome}</Text>
                <Text style={S.sub}>
                  {porVisita
                    ? (idioma === 'es' ? 'Cobro de hoy' : 'Recebimento de hoje')
                    : `${t.parcela} ${parcela.numero_parcela} · ${parcela.numero_parcela}/${totalParcelas}`}
                </Text>
              </View>
              {/* Fechar explícito. Tocar fora e arrastar a folha já fechavam,
                  mas nenhum dos dois é visível — quem não conhece o gesto
                  ficava preso numa tela de dinheiro. */}
              <TouchableOpacity style={S.fechar} onPress={onClose} hitSlop={10} disabled={processando}>
                <Ionicons name="close" size={20} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {/* Histórico de parciais (só se parcial) */}
            {isParcial && parciais.length > 0 && (
              <View style={S.parcialBox}>
                <Text style={S.parcialTit}>{t.pagamentosParciaisLbl || 'Pagamentos parciais'}</Text>
                {parciais.map((p, i) => (
                  <View key={i} style={S.parcialLinha}>
                    <Text style={S.parcialTx}>{fmtData(p.dataLiq)} {p.dataLiq ? `· ${t.liquidacaoLbl || 'Liq.'} ${fmtData(p.dataLiq)}` : ''}</Text>
                    <Text style={S.parcialVal}>{fmt(p.valor)}</Text>
                  </View>
                ))}
              </View>
            )}

            {/* Grupo de radios */}
            <View style={S.grupo} pointerEvents={processando ? 'none' : 'auto'}>
              {/* Saldo — só se parcial */}
              {isParcial && (
                <View style={[S.opcao, opcao === 'saldo' && S.opcaoSel]}>
                  <TouchableOpacity style={S.opcaoHead} onPress={() => setOpcao('saldo')} activeOpacity={0.7}>
                    <View style={S.opcaoEsq}>
                      <View style={[S.iconeBox, { backgroundColor: opcao === 'saldo' ? '#6366F1' : '#ECFDF5' }]}>
                        <Ionicons name="cash-outline" size={17} color={opcao === 'saldo' ? '#fff' : '#10B981'} />
                      </View>
                      <Text style={[S.opcaoLbl, opcao === 'saldo' && S.opcaoLblSel]}>{t.pagarSaldo || 'Pagar saldo'}</Text>
                    </View>
                    <View style={S.opcaoDir}>
                      <Text style={S.opcaoVal}>{fmt(mostrarCredito ? valorSaldo : valorSaldoLimitado)}</Text>
                      {creditoSaldo > 0 && mostrarCredito && (
                        <Text style={S.opcaoComp}>
                          {fmt(valorSaldoLimitado)} {t.dinheiroLbl || 'dinheiro'} + {fmt(creditoSaldo)} {t.creditoLbl2 || 'crédito'}
                        </Text>
                      )}
                    </View>
                  </TouchableOpacity>
                  {opcao === 'saldo' && (
                    <View style={{ marginTop: 10 }}>
                      {cenario(valorSaldoLimitado, creditoSaldo)}
                      {botao(
                        `${t.confirmar || 'Confirmar'} ${fmt(valorSaldoLimitado)}`,
                        () => onPagarValor(valorSaldoLimitado, creditoSaldo),
                      )}
                    </View>
                  )}
                </View>
              )}

              {/* Cheia */}
              <View style={[S.opcao, opcao === 'cheia' && S.opcaoSel]}>
                <TouchableOpacity style={S.opcaoHead} onPress={() => setOpcao('cheia')} activeOpacity={0.7}>
                  <View style={S.opcaoEsq}>
                    <View style={[S.iconeBox, { backgroundColor: opcao === 'cheia' ? '#6366F1' : '#ECFDF5' }]}>
                      <Ionicons name="wallet-outline" size={17} color={opcao === 'cheia' ? '#fff' : '#10B981'} />
                    </View>
                    <Text style={[S.opcaoLbl, opcao === 'cheia' && S.opcaoLblSel]}>{t.pagar1Cheia || 'Pagar 1 parcela cheia'}</Text>
                  </View>
                  <View style={S.opcaoDir}>
                    <Text style={S.opcaoVal}>{fmt(creditoCheio > 0 && mostrarCredito ? valorCheio : valorCheioLimitado)}</Text>
                    {creditoCheio > 0 && mostrarCredito && (
                      <Text style={S.opcaoComp}>
                        {fmt(valorCheioLimitado)} {t.dinheiroLbl || 'dinheiro'} + {fmt(creditoCheio)} {t.creditoLbl2 || 'crédito'}
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
                {opcao === 'cheia' && (
                  <View style={{ marginTop: 10 }}>
                    {cenario(valorCheioLimitado, creditoCheio)}
                    {botao(
                      `${t.confirmar || 'Confirmar'} ${fmt(valorCheioLimitado)}`,
                      () => onPagarValor(valorCheioLimitado, creditoCheio),
                    )}
                  </View>
                )}
              </View>

              {/* Valor livre */}
              <View style={[S.opcao, opcao === 'livre' && S.opcaoSel]}>
                <TouchableOpacity style={S.opcaoHead} onPress={() => setOpcao('livre')} activeOpacity={0.7}>
                  <View style={S.opcaoEsq}>
                    <View style={[S.iconeBox, { backgroundColor: opcao === 'livre' ? '#6366F1' : '#F3F4F6' }]}>
                      <Ionicons name="create-outline" size={17} color={opcao === 'livre' ? '#fff' : '#6B7280'} />
                    </View>
                    <Text style={[S.opcaoLbl, opcao === 'livre' && S.opcaoLblSel]}>{t.valorLivre || 'Valor livre'}</Text>
                  </View>
                  <Text style={S.opcaoHint}>{t.digitarLbl || 'digitar'}</Text>
                </TouchableOpacity>
                {opcao === 'livre' && (
                  <View style={{ marginTop: 10 }}>
                    <View style={S.inputBox}>
                      <Text style={S.currency}>$</Text>
                      <TextInput
                        style={S.input}
                        value={valorLivre}
                        onChangeText={(v) => { setValorLivre(limitarCasas(v)); if (erro) setErro(null); }}
                        keyboardType="decimal-pad"
                        placeholder="0,00"
                        placeholderTextColor="#9CA3AF"
                        autoFocus
                        underlineColorAndroid="transparent"
                      />
                    </View>
                    {erro && <Text style={S.erro}>{erro}</Text>}
                    {parseValor(valorLivre) > 0 && cenario(parseValor(valorLivre))}
                    {botao(
                      parseValor(valorLivre) > 0
                        ? `${t.confirmar || 'Confirmar'} ${fmt(parseValor(valorLivre))}`
                        : (t.confirmar || 'Confirmar'),
                      confirmarValorLivre,
                    )}
                  </View>
                )}
              </View>

              {/* Usar crédito — radio com resumo + confirmar */}
              {creditoDisponivel > 0 && mostrarCredito && (
                <View style={[S.opcao, opcao === 'credito' && S.opcaoSel]}>
                  <TouchableOpacity style={S.opcaoHead} onPress={() => setOpcao('credito')} activeOpacity={0.7}>
                    <View style={S.opcaoEsq}>
                      <View style={[S.iconeBox, { backgroundColor: opcao === 'credito' ? '#6366F1' : '#EEF2FF' }]}>
                        <Ionicons name="card-outline" size={17} color={opcao === 'credito' ? '#fff' : '#4F46E5'} />
                      </View>
                      <Text style={[S.opcaoLbl, opcao === 'credito' && S.opcaoLblSel]}>{t.usarCredito || 'Usar crédito'}</Text>
                    </View>
                    <Text style={S.opcaoCred}>{fmt(creditoDisponivel)}</Text>
                  </TouchableOpacity>
                  {opcao === 'credito' && (
                    <View style={{ marginTop: 10 }}>
                      <Text style={S.resumoTx}>{t.usarCreditoResumo || 'O crédito será aplicado a partir desta parcela.'}</Text>
                      {botao(t.confirmar || 'Confirmar', onUsarCredito)}
                    </View>
                  )}
                </View>
              )}

              {/* Pagar mais de 1 — nao e escolha, e caminho: leva para a selecao.
                  Era um radio que revelava um botao "Selecionar parcelas" para
                  fazer exatamente o que o toque na opcao ja dizia. A seta no
                  fim da linha avisa que daqui se sai da folha. */}
              <View style={S.opcao}>
                <TouchableOpacity style={S.opcaoHead} onPress={onPagarMultiplas} activeOpacity={0.7} disabled={processando}>
                  <View style={S.opcaoEsq}>
                    <View style={[S.iconeBox, { backgroundColor: '#F3F4F6' }]}>
                      <Ionicons name="list-outline" size={17} color="#6B7280" />
                    </View>
                    <Text style={S.opcaoLbl}>{t.pagarVarias || 'Pagar mais de 1 parcela'}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
                </TouchableOpacity>
              </View>

              {/* Quitar empréstimo — radio com resumo + confirmar */}
              <View style={[S.opcao, S.opcaoQuitar, opcao === 'quitar' && S.opcaoQuitarSel]}>
                <TouchableOpacity style={S.opcaoHead} onPress={() => setOpcao('quitar')} activeOpacity={0.7}>
                  <View style={S.opcaoEsq}>
                    <View style={[S.iconeBox, { backgroundColor: opcao === 'quitar' ? '#DC2626' : '#FEE2E2' }]}>
                      <Ionicons name="checkmark-done-outline" size={17} color={opcao === 'quitar' ? '#fff' : '#DC2626'} />
                    </View>
                    <Text style={[S.opcaoLbl, { color: '#991B1B' }, opcao === 'quitar' && { fontWeight: '700' }]}>{t.quitarEmprestimo || 'Quitar empréstimo'}</Text>
                  </View>
                  <Text style={[S.opcaoVal, { color: '#991B1B' }]}>{fmt(qDinheiro)}</Text>
                </TouchableOpacity>
                {opcao === 'quitar' && (
                  <View style={{ marginTop: 10 }}>
                    {/* ⚠ `saldoEmprestimo` JA E LIQUIDO de credito
                        (`emprestimos.valor_saldo`, descontado pelo gatilho), e
                        por isso e exatamente o dinheiro que
                        `fn_quitar_emprestimo` exige.

                        Antes isto mostrava duas linhas soltas:
                            Saldo do emprestimo   265,00   <- ja liquido
                            Credito disponivel     23,00   <- sem sinal
                        e quem le subtrai de novo. Era literalmente o
                        "garanta que o credito seja descontado apenas uma vez"
                        do Julio em 24/10/2026 -- nao na conta, na LEITURA. A
                        tela de confirmacao seguinte ja mostrava a conta certa,
                        mas quem decide clicar le esta.

                        Agora a conta aparece inteira e fecha de cima para
                        baixo. O bruto sai de `liquido + credito` porque o
                        payload do dia nao traz a soma das parcelas: 98,2% do
                        credito da base esta numa parcela paga em dia anterior,
                        fora da consulta. Quando o credito passa da divida o
                        liquido vira 0 e esta soma erra -- mas ai a funcao
                        recusa a quitacao, dizendo para resolver a sobra. */}
                    {qCredito > 0 && mostrarCredito ? (
                      <>
                        <View style={S.resumoLinha}>
                          <Text style={S.resumoLbl}>{t.parcelasAbertoLbl || 'Parcelas em aberto'}</Text>
                          <Text style={S.resumoVal}>{fmt(qBruto)}</Text>
                        </View>
                        <View style={S.resumoLinha}>
                          <Text style={[S.resumoLbl, { color: '#4F46E5' }]}>{t.creditoClienteLbl || 'Crédito do cliente'}</Text>
                          <Text style={[S.resumoVal, { color: '#4F46E5' }]}>− {fmt(Math.min(qCredito, qBruto))}</Text>
                        </View>
                        <View style={S.divider} />
                        <View style={S.resumoLinha}>
                          <Text style={S.novoLbl}>{t.aReceberLbl || 'A receber em dinheiro'}</Text>
                          <Text style={S.novoVal}>{fmt(qDinheiro)}</Text>
                        </View>
                      </>
                    ) : (
                      <View style={S.resumoLinha}>
                        <Text style={S.resumoLbl}>{t.saldoTotalLbl || 'Saldo do empréstimo'}</Text>
                        <Text style={S.resumoVal}>{fmt(qDinheiro)}</Text>
                      </View>
                    )}
                    {botao(`${t.confirmar || 'Confirmar'} ${fmt(qDinheiro)}`, onQuitarEmprestimo, true)}
                  </View>
                )}
              </View>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ─── Styles ─────────────────────────────────────────────────────────────────

const S = StyleSheet.create({
  fechar: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: '#F3F4F6', alignItems: 'center', justifyContent: 'center',
  },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  folha: { backgroundColor: '#fff', borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 18, paddingBottom: 24, maxHeight: '88%' },
  handle: { width: 40, height: 4, backgroundColor: '#D1D5DB', borderRadius: 99, alignSelf: 'center', marginTop: 10, marginBottom: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  avatar: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#6366F1', justifyContent: 'center', alignItems: 'center' },
  avatarTx: { color: '#fff', fontWeight: '700', fontSize: 15 },
  cliente: { fontSize: 16, fontWeight: '700', color: '#1F2937' },
  sub: { fontSize: 12, color: '#6B7280', marginTop: 2 },
  parcialBox: { backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 12, padding: 12, marginTop: 12, marginBottom: 14 },
  parcialTit: { fontSize: 11, fontWeight: '700', color: '#B45309', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 },
  parcialLinha: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  parcialTx: { fontSize: 12, color: '#92400E', flexShrink: 1 },
  parcialVal: { fontSize: 12, fontWeight: '700', color: '#92400E' },
  grupo: { marginTop: 12 },
  opcao: { borderWidth: 1, borderColor: '#E5E7EB', borderRadius: 14, padding: 13, marginBottom: 9 },
  opcaoSel: { borderWidth: 2, borderColor: '#6366F1', backgroundColor: '#F5F3FF', shadowColor: '#6366F1', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  opcaoQuitar: { borderColor: '#FCA5A5', backgroundColor: '#FEF2F2' },
  opcaoQuitarSel: { borderWidth: 2, borderColor: '#DC2626', backgroundColor: '#FEF2F2', shadowColor: '#DC2626', shadowOpacity: 0.12, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  // A linha CEDE largura: a esquerda (icone + rotulo) cresce e encolhe, e a
  // direita encolhe antes de estourar. Sem isso a largura vira a SOMA dos
  // conteudos e o Android corta o que passa da borda, em silencio.
  opcaoHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  opcaoEsq: { flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1, minWidth: 0 },
  opcaoDir: { alignItems: 'flex-end', flexShrink: 1 },
  iconeBox: { width: 34, height: 34, borderRadius: 10, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: '#9CA3AF' },
  radioOn: { borderWidth: 5, borderColor: '#6366F1' },
  opcaoLbl: { fontSize: 14, color: '#1F2937', flexShrink: 1 },
  opcaoLblSel: { fontWeight: '700' },
  opcaoVal: { fontSize: 17, fontWeight: '700', color: '#1F2937' },
  opcaoComp: { fontSize: 11, color: '#4F46E5', fontWeight: '600', marginTop: 2, textAlign: 'right' },
  opcaoHint: { fontSize: 12, color: '#9CA3AF' },
  opcaoCred: { fontSize: 14, fontWeight: '700', color: '#4F46E5' },
  resumoTx: { fontSize: 13, color: '#6B7280', marginBottom: 8 },
  resumoLinha: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3, gap: 10 },
  resumoLbl: { fontSize: 13, color: '#6B7280', flexShrink: 1 },
  resumoVal: { fontSize: 13, fontWeight: '600', color: '#1F2937', flexShrink: 1, textAlign: 'right' },
  btnConfirmar: { backgroundColor: '#10B981', borderRadius: 10, padding: 12, alignItems: 'center', marginTop: 11, shadowColor: '#10B981', shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  btnConfirmarTx: { fontSize: 14, fontWeight: '700', color: '#fff' },
  btnOcupado: { opacity: 0.75 },
  btnLinha: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cenario: { backgroundColor: '#F9FAFB', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: '#E5E7EB' },
  novoLbl: { fontSize: 14, fontWeight: '700', color: '#1F2937', flexShrink: 1 },
  novoVal: { fontSize: 17, fontWeight: '700', color: '#1F2937' },
  btnQuitar: { backgroundColor: '#DC2626', shadowColor: '#DC2626' },
  inputBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F9FAFB', borderRadius: 10, borderWidth: 1, borderColor: '#E5E7EB', paddingHorizontal: 12, paddingVertical: 8, width: '100%', overflow: 'hidden' },
  currency: { fontSize: 18, fontWeight: '700', color: '#6B7280', marginRight: 8 },
  input: { flex: 1, fontSize: 20, fontWeight: '700', color: '#1F2937', padding: 0, height: 30, minWidth: 0 },
  erro: { fontSize: 12, color: '#DC2626', marginTop: 6 },
  divider: { height: 1, backgroundColor: '#E5E7EB', marginVertical: 10 },
  outras: {},
  outraBtn: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 4, borderBottomWidth: 0.5, borderBottomColor: '#E5E7EB', gap: 10 },
  outraTx: { fontSize: 14, color: '#1F2937', flexShrink: 1 },
  outraCred: { fontSize: 14, fontWeight: '600', color: '#4F46E5' },
});