import NetInfo from '@react-native-community/netinfo';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Dimensions, Modal, Platform, RefreshControl, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text, TextInput } from '../components/texto';
import { ModalExtrato, ModalFinanceiro, ModalMicroseguro, ModalPagamentos } from '../components/LiquidacaoDetalhes';
import { ModalNotasLista } from '../components/NotasComponent';
import { useAuth } from '../contexts/AuthContext';
import { useLiquidacaoContext } from '../contexts/LiquidacaoContext';
import { supabase } from '../services/supabase';
import { buscarConflitos, ConflitoAbertura, diaCurto, encerrarConflitos } from '../services/solicitacoesAbertura';
import { LiquidacaoDiaria } from '../types';

// Linha de fn_solicitacoes_do_fechamento.
type PendenciaFechamento = {
  id: string; tipo_solicitacao: string; status: string; cliente_nome: string | null;
  valor: number | string | null; data_solicitada: string | null; created_at: string; bloqueia: boolean;
};
const TIPO_SOLICITACAO_ROTULO: Record<string, { pt: string; es: string }> = {
  VENDA_EXCEDE_LIMITE:       { pt: 'Venda acima do limite',     es: 'Venta sobre el límite' },
  RENOVACAO_EXCEDE_LIMITE:   { pt: 'Renovação acima do limite', es: 'Renovación sobre el límite' },
  RENOVACAO_EXCEDE_ANTERIOR: { pt: 'Renovação acima do último', es: 'Renovación sobre el anterior' },
  VENDA_TAXA_ZERO:           { pt: 'Venda a 0% de juros',        es: 'Venta al 0% de interés' },
  RENOVACAO_TAXA_ZERO:       { pt: 'Empréstimo a 0% de juros',   es: 'Préstamo al 0% de interés' },
  DESPESA_EXCEDE_LIMITE:     { pt: 'Despesa acima do limite',   es: 'Gasto sobre el límite' },
  RECEITA_EXCEDE_LIMITE:     { pt: 'Receita acima do limite',   es: 'Ingreso sobre el límite' },
  ESTORNO_PAGAMENTO:         { pt: 'Estorno de pagamento',      es: 'Reverso de pago' },
  CANCELAR_EMPRESTIMO:       { pt: 'Cancelar empréstimo',       es: 'Cancelar préstamo' },
  QUITAR_COM_DESCONTO:       { pt: 'Quitar com desconto',       es: 'Liquidar con descuento' },
  CLIENTE_OUTRA_ROTA:        { pt: 'Cliente de outra rota',     es: 'Cliente de otra ruta' },
  RENEGOCIACAO:              { pt: 'Renegociação',              es: 'Renegociación' },
  EMPRESTIMO_ADICIONAL:      { pt: 'Empréstimo adicional',      es: 'Préstamo adicional' },
};
import { mensagemErro } from '../utils/mensagemErro';
import { moedaJunta, data as dataBr, dataExtenso, chaveData } from '../utils/formato';

type Language = 'pt-BR' | 'es';

interface ContaRota {
  id: string;
  saldo_atual: number;
}

interface DiaCalendario {
  data: Date;
  diaNumero: number;
  mesAtual: boolean;
  ehHoje: boolean;
  ehFuturo: boolean;
  liquidacao: LiquidacaoDiaria | null;
}

const textos = {
  'pt-BR': {
    titulo: 'Liquidação Diária',
    aberto: 'ABERTO',
    fechado: 'FECHADO',
    verOutrasDatas: 'Ver Outras Datas',
    notas: 'Notas',
    voltarHoje: 'Voltar para Hoje',
    meta: 'META',
    atual: 'ATUAL',
    progresso: 'PROGRESSO',
    resumoClientes: 'Resumo de Clientes',
    clientesIniciais: 'Clientes Iniciais:',
    clientesDoDia: 'Do dia:',
    clientesVencidos: 'Vencidos:',
    deOutroDia: 'de parcelas de outro dia',
    clientesNovos: 'Clientes Novos:',
    clientesRenovados: 'Clientes Renovados:',
    clientesRenegociados: 'Clientes Renegociados:',
    clientesQuitados: 'Clientes Quitados:',
    totalClientes: 'Total de Clientes:',
    controlesFinanceiros: 'Controles Financeiros',
    caixa: 'Caixa',
    inicial: 'Inicial:',
    pagamentos: 'Pagamentos',
    pagos: 'Clientes pagos',
    naoPagos: 'Não pagos:',
    efetividade: 'Efetividade:',
    recebido: 'Recebido:',
    outrasOperacoes: 'Outras Operações',
    vendas: 'Vendas',
    receitas: 'Receitas',
    despesas: 'Despesas',
    microSeguro: 'MICRO SEGURO',
    totalDoDia: 'Total do Dia',
    quantidade: 'Quantidade',
    contratos: 'contratos',
    encerrarDia: 'Encerrar Dia',
    diaEncerrado: 'Dia Encerrado',
    iniciarDia: 'Iniciar Dia',
    encerrando: 'Encerrando...',
    nenhumaLiquidacao: 'Nenhuma liquidação aberta',
    confirmarEncerramento: 'Deseja realmente encerrar o dia?',
    atencao: 'Atenção: Você não poderá mais adicionar movimentos nesta data após encerrar.',
    cancelar: 'Cancelar',
    confirmar: 'Confirmar',
    caixaInicialAutomatico: 'Caixa inicial (automático):',
    infoSaldoConta: 'O valor do caixa inicial é automaticamente o saldo atual da conta da rota.',
    abrirDiaAnterior: 'Abrir dia anterior?',
    seletorDataTitulo: 'Selecionar data',
    avisoRetroativo: 'Liquidação retroativa para',
    confirmarRetroativo: 'Você está abrindo uma liquidação para uma data passada. Deseja continuar?',
    diaOcupado: 'Já existe liquidação',
    diasDisponiveis: 'Dias disponíveis (últimos 30 dias)',
    selecioneData: 'Selecione uma Data',
    semLiquidacaoCalendario: 'Não há liquidação aberta para hoje. Selecione uma data no calendário abaixo para visualizar os dados.',
    legenda: 'Legenda:',
    legendaAberto: 'Aberto',
    legendaFechado: 'Fechado',
    legendaAprovado: 'Aprovado',
    legendaSemRegistro: 'Sem registro',
    visualizando: 'Visualizando:',
    fecharCalendario: 'Voltar à Liquidação',
    meses: ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'],
    diasSemana: ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'],
    // Validação de abertura
    validacaoTitulo: 'Autorização Necessária',
    validacaoDiasFaltantes: 'Existem dias sem liquidação',
    validacaoRetroativa: 'Abertura de dia anterior',
    validacaoMotivo: 'Informe o motivo da solicitação:',
    validacaoEnviar: 'Solicitar Autorização',
    validacaoAguardando: 'Solicitação Enviada',
    validacaoAguardandoMsg: 'Aguarde a aprovação do supervisor. Você será notificado quando aprovado.',
    validacaoMotivoPlaceholder: 'Ex: Esqueci de abrir ontem, preciso lançar cobranças...',
  },
  'es': {
    titulo: 'Liquidación Diaria',
    aberto: 'ABIERTO',
    fechado: 'CERRADO',
    verOutrasDatas: 'Ver Otras Fechas',
    notas: 'Notas',
    voltarHoje: 'Volver a Hoy',
    clientesDoDia: 'Del dia:',
    clientesVencidos: 'Vencidos:',
    deOutroDia: 'de cuotas de otro dia',
    meta: 'META',
    atual: 'ACTUAL',
    progresso: 'PROGRESO',
    resumoClientes: 'Resumen de Clientes',
    clientesIniciais: 'Clientes Iniciales:',
    clientesNovos: 'Clientes Nuevos:',
    clientesRenovados: 'Clientes Renovados:',
    clientesRenegociados: 'Clientes Renegociados:',
    clientesQuitados: 'Clientes Liquidados:',
    totalClientes: 'Total de Clientes:',
    controlesFinanceiros: 'Controles Financieros',
    caixa: 'Caja',
    inicial: 'Inicial:',
    pagamentos: 'Pagos',
    pagos: 'Clientes pagados',
    naoPagos: 'No pagados:',
    efetividade: 'Efectividad:',
    recebido: 'Recaudado:',
    outrasOperacoes: 'Otras Operaciones',
    vendas: 'Ventas',
    receitas: 'Ingresos',
    despesas: 'Gastos',
    microSeguro: 'MICRO SEGURO',
    totalDoDia: 'Total del Día',
    quantidade: 'Cantidad',
    contratos: 'contratos',
    encerrarDia: 'Cerrar Día',
    diaEncerrado: 'Día Cerrado',
    iniciarDia: 'Iniciar Día',
    encerrando: 'Cerrando...',
    nenhumaLiquidacao: 'Ninguna liquidación abierta',
    confirmarEncerramento: '¿Desea cerrar el día?',
    atencao: 'Atención: No podrá agregar más movimientos después de cerrar.',
    cancelar: 'Cancelar',
    confirmar: 'Confirmar',
    caixaInicialAutomatico: 'Caja inicial (automático):',
    infoSaldoConta: 'El valor de la caja inicial es automáticamente el saldo actual de la cuenta de la ruta.',
    abrirDiaAnterior: '¿Abrir día anterior?',
    seletorDataTitulo: 'Seleccionar fecha',
    avisoRetroativo: 'Liquidación retroactiva para',
    confirmarRetroativo: 'Está abriendo una liquidación para una fecha pasada. ¿Desea continuar?',
    diaOcupado: 'Ya existe liquidación',
    diasDisponiveis: 'Días disponibles (últimos 30 días)',
    selecioneData: 'Seleccione una Fecha',
    semLiquidacaoCalendario: 'No hay liquidación abierta para hoy. Seleccione una fecha en el calendario a continuación.',
    legenda: 'Leyenda:',
    legendaAberto: 'Abierto',
    legendaFechado: 'Cerrado',
    legendaAprovado: 'Aprobado',
    legendaSemRegistro: 'Sin registro',
    visualizando: 'Visualizando:',
    fecharCalendario: 'Volver a Liquidación',
    meses: ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'],
    diasSemana: ['D', 'L', 'M', 'M', 'J', 'V', 'S'],
    // Validación de apertura
    validacaoTitulo: 'Autorización Necesaria',
    validacaoDiasFaltantes: 'Existen días sin liquidación',
    validacaoRetroativa: 'Apertura de día anterior',
    validacaoMotivo: 'Informe el motivo de la solicitud:',
    validacaoEnviar: 'Solicitar Autorización',
    validacaoAguardando: 'Solicitud Enviada',
    validacaoAguardandoMsg: 'Espere la aprobación del supervisor. Será notificado cuando sea aprobado.',
    validacaoMotivoPlaceholder: 'Ej: Olvidé abrir ayer, necesito registrar cobros...',
  }
};

const showAlert = (title: string, msg?: string) => {
  if (typeof window !== 'undefined' && window.alert) {
    window.alert(msg ? `${title}\n${msg}` : title);
  } else {
    Alert.alert(title, msg);
  }
};

export default function LiquidacaoScreen({ navigation }: any) {
  const { vendedor, idioma } = useAuth();
  const liqCtx = useLiquidacaoContext();
  const [liquidacao, setLiquidacao] = useState<LiquidacaoDiaria | null>(null);
  const [todasLiquidacoes, setTodasLiquidacoes] = useState<LiquidacaoDiaria[]>([]);
  const [loading, setLoading] = useState(true);
  // A primeira carga falhou e nenhuma deu certo ainda. Sem isto, a falha caía
  // no ramo "Nenhuma liquidação aberta" — e o dia podia estar aberto.
  const [falhaCarga, setFalhaCarga] = useState(false);
  const carregouLiqRef = useRef(false);
  const [refreshing, setRefreshing] = useState(false);
  const language: Language = idioma || 'pt-BR';
  const [fechando, setFechando] = useState(false);
  const [fechandoEtapa, setFechandoEtapa] = useState<'confirmar' | 'pendencias' | 'processando' | 'gerando'>('confirmar');
  // Solicitações da rota que o fechamento mostra (fn_solicitacoes_do_fechamento):
  // `bloqueia` = PENDENTE, trava o fechamento; o resto é aprovada e não usada, só avisa.
  const [pendenciasFechamento, setPendenciasFechamento] = useState<PendenciaFechamento[]>([]);
  const [vendasReal, setVendasReal] = useState(0);
  const [qtdVendasReal, setQtdVendasReal] = useState(0);
  const [modalIniciarVisible, setModalIniciarVisible] = useState(false);
  const [dataRetroativa, setDataRetroativa] = useState<string | null>(null); // 'YYYY-MM-DD'
  const [mostrarSeletorData, setMostrarSeletorData] = useState(false);
  const [datasOcupadas, setDatasOcupadas] = useState<Set<string>>(new Set());
  const [modalFecharVisible, setModalFecharVisible] = useState(false);
  const [extratoFechamentoVisible, setExtratoFechamentoVisible] = useState(false);
  const [liqFechadaId, setLiqFechadaId] = useState<string | null>(null);
  const [liqFechadaCaixaInicial, setLiqFechadaCaixaInicial] = useState(0);
  const [liqFechadaCaixaFinal, setLiqFechadaCaixaFinal] = useState(0);
  
  // Modais dos cards
  const [modalExtratoVisible, setModalExtratoVisible] = useState(false);
  const [modalPagamentosVisible, setModalPagamentosVisible] = useState(false);
  const [modalVendasVisible, setModalVendasVisible] = useState(false);
  const [modalReceitasVisible, setModalReceitasVisible] = useState(false);
  const [modalDespesasVisible, setModalDespesasVisible] = useState(false);
  const [modalMicroseguroVisible, setModalMicroseguroVisible] = useState(false);
  const [modalNotasVisible, setModalNotasVisible] = useState(false);
  const [notasCount, setNotasCount] = useState(0);
  const [contaRota, setContaRota] = useState<ContaRota | null>(null);
  const [salvando, setSalvando] = useState(false);
  
  // Estados para validação de abertura
  const [modalValidacaoVisible, setModalValidacaoVisible] = useState(false);
  const [validacaoInfo, setValidacaoInfo] = useState<{
    tipo: string;
    mensagem: string;
    diasFaltantes: string[];
    dataSolicitada: string | null;
  } | null>(null);
  const [motivoSolicitacao, setMotivoSolicitacao] = useState('');
  const [enviandoSolicitacao, setEnviandoSolicitacao] = useState(false);
  
  // Estados para modal de confirmação de substituição de solicitação
  const [modalSubstituirVisible, setModalSubstituirVisible] = useState(false);
  const [substituirInfo, setSubstituirInfo] = useState<{
    solicitacaoAnteriorId: string;
    dataAnterior: string;
    dataNova: string;
    resultadoValidacao: any;
    dataLiquidacao: string | null;
  } | null>(null);
  const [processandoSubstituicao, setProcessandoSubstituicao] = useState(false);
  
  // Totais calculados do financeiro (mais confiáveis que campos da liquidação)
  const [receitasFinanceiras, setReceitasFinanceiras] = useState({ total: 0, qtd: 0 });
  const [totalParcelasPagas, setTotalParcelasPagas] = useState(0);
  
  // Estados do Calendário
  const [mostrarCalendario, setMostrarCalendario] = useState(false);
  // Solicitações de abertura da rota (YYYY-MM-DD → status). Servem para
  // destacar no calendário o dia que o vendedor pediu para abrir — sem isso
  // ele não consegue distinguir os pedidos quando há vários.
  // Estado por dia: 'PENDENTE' | 'APROVADO' (válido) | 'EXPIRADO' | 'REJEITADO'.
  // 'EXPIRADO' é derivado — a coluna `status` continua 'APROVADO' no banco, mas
  // a autorização só vale enquanto `expira_em > NOW()` (regra da seção 6 de
  // fn_validar_abertura_liquidacao). Sem essa distinção o calendário anunciava
  // "pode abrir" para autorização vencida, e o vendedor batia no pedido de
  // nova autorização sem entender por quê.
  const [solicAberturaPorDia, setSolicAberturaPorDia] = useState<Map<string, string>>(new Map());
  // Pulso do alerta no calendário. Um único valor animado serve todos os dias
  // — criar um por célula seria desperdício e eles piscariam fora de sincronia.
  const pulso = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulso, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(pulso, { toValue: 0, duration: 650, useNativeDriver: true }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [pulso]);
  const [modoVisualizacao, setModoVisualizacaoLocal] = useState(false);
  const [dataVisualizacao, setDataVisualizacaoLocal] = useState<Date | null>(null);
  const [mesAtual, setMesAtual] = useState(new Date().getMonth());
  const [anoAtual, setAnoAtual] = useState(new Date().getFullYear());
  
  // Wrappers que sincronizam estado local → contexto compartilhado
  const setModoVisualizacao = useCallback((v: boolean) => {
    setModoVisualizacaoLocal(v);
    liqCtx.setModoVisualizacao(v);
    // Ao SAIR da visualização, limpar o id de visualização (evita resíduo que
    // faria a próxima entrada em Clientes/Home ler um dia antigo).
    if (!v) liqCtx.setLiquidacaoIdVisualizacao(null);
  }, [liqCtx]);

  const setDataVisualizacao = useCallback((d: Date | null) => {
    setDataVisualizacaoLocal(d);
    liqCtx.setDataVisualizacao(d ? chaveData(d) : null);
  }, [liqCtx]);

  // Sincroniza a liquidação ABERTA no contexto quando a liquidação muda.
  // ⭐ NÃO mexemos em liquidacaoIdVisualizacao aqui — esse id é gerenciado
  // exclusivamente pelos pontos de entrada em visualização (seleção de data)
  // e pela saída (voltar para hoje). Setá-lo aqui com liquidacao.id corrompia
  // o Context (a aberta sobrescrevia o dia visualizado).
  useEffect(() => {
    if (liquidacao && (liquidacao.status === 'ABERTO' || liquidacao.status === 'ABERTA' || liquidacao.status === 'REABERTO')) {
      liqCtx.setLiquidacaoAtual(liquidacao);
    } else if (!modoVisualizacao) {
      liqCtx.setLiquidacaoAtual(null);
    }
  }, [liquidacao?.id, liquidacao?.status]);

  // Recalcular vendas reais (excluindo renegociações) sempre que liquidação mudar
  useEffect(() => {
    if (!liquidacao?.id) { setVendasReal(0); setQtdVendasReal(0); return; }
    (async () => {
      const { data: empsData } = await supabase
        .from('emprestimos')
        .select('id, valor_principal, tipo_emprestimo')
        .eq('liquidacao_id', liquidacao.id)
        .gte('created_at', liquidacao.data_abertura)
        .neq('status', 'CANCELADO')
        .neq('tipo_emprestimo', 'RENEGOCIACAO');
      const emps = empsData || [];
      setVendasReal(emps.reduce((s: number, e: any) => s + parseFloat(e.valor_principal || 0), 0));
      setQtdVendasReal(emps.length);
    })();
  }, [liquidacao?.id, liquidacao?.total_emprestado_dia]);

  // Buscar contagem de notas ativas da liquidação atual (só do vendedor)
  useEffect(() => {
    if (!vendedor?.rota_id || !liquidacao?.id) { setNotasCount(0); return; }
    (async () => {
      try {
        const { data } = await supabase.rpc('fn_contar_notas_ativas', {
          p_rota_id: vendedor.rota_id,
          p_liquidacao_id: liquidacao.id,
          p_vendedor_id: vendedor.id,
        });
        const res = Array.isArray(data) ? data[0] : data;
        setNotasCount(res?.total || 0);
      } catch { }
    })();
  }, [liquidacao?.id, liquidacao?.updated_at, vendedor?.rota_id, vendedor?.id]);

  // Buscar totais de receitas financeiras (sem cobranças) e total parcelas pagas
  useEffect(() => {
    if (!liquidacao?.id) { 
      setReceitasFinanceiras({ total: 0, qtd: 0 }); 
      setTotalParcelasPagas(0); 
      return; 
    }
    (async () => {
      try {
        // Receitas financeiras (RECEBER, excluindo cobranças e microseguros)
        const { data: recData } = await supabase
          .from('financeiro')
          .select('valor')
          .eq('liquidacao_id', liquidacao.id)
          .eq('tipo', 'RECEBER')
          .eq('status', 'PAGO')
          .not('categoria', 'in', '("COBRANCA_PARCELAS","COBRANCA_CUOTAS","VENDA_MICROSEGURO","MICROSEGURO")');
        
        const recTotal = (recData || []).reduce((s: number, r: any) => s + parseFloat(r.valor || 0), 0);
        setReceitasFinanceiras({ total: recTotal, qtd: (recData || []).length });

        // Total recebido de parcelas pagas
        const { data: pagData } = await supabase
          .from('financeiro')
          .select('valor')
          .eq('liquidacao_id', liquidacao.id)
          .eq('tipo', 'RECEBER')
          .eq('status', 'PAGO')
          .in('categoria', ['COBRANCA_PARCELAS', 'COBRANCA_CUOTAS']);
        
        const pagTotal = (pagData || []).reduce((s: number, r: any) => s + parseFloat(r.valor || 0), 0);
        setTotalParcelasPagas(pagTotal);
      } catch { }
    })();
  }, [
    liquidacao?.id, 
    liquidacao?.updated_at, 
    liquidacao?.valor_recebido_dia, 
    (liquidacao as any)?.clientes_pagos,
    (liquidacao as any)?.total_receitas_dia,    // ⭐ trigger atualiza após nova receita
    (liquidacao as any)?.qtd_receitas_dia,
    (liquidacao as any)?.total_despesas_dia,
    (liquidacao as any)?.qtd_despesas_dia,
  ]);
  
  // Dados do modo visualização (dias sem liquidação)
  const [dadosVisualizacao, setDadosVisualizacao] = useState<{
    totalClientes: number;
    clientesAtivos: number;
    clientesInativos: number;
    clientesList: any[];
  } | null>(null);
  const [loadingVisualizacao, setLoadingVisualizacao] = useState(false);

  // Estado de conectividade
  const [isConnected, setIsConnected] = useState(true);

  const t = textos[language];
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  // Bloqueia navegação para meses futuros
  const ehMesAtualOuFuturo = anoAtual > hoje.getFullYear() ||
    (anoAtual === hoje.getFullYear() && mesAtual >= hoje.getMonth());

  // Bloqueia navegação para mais de 2 meses atrás
  const limiteAnterior = new Date(hoje.getFullYear(), hoje.getMonth() - 2, 1);
  const ehMuitoAntigo = anoAtual < limiteAnterior.getFullYear() ||
    (anoAtual === limiteAnterior.getFullYear() && mesAtual < limiteAnterior.getMonth());

  // ⭐ Ref sempre com os valores ATUAIS de visualização do Context. O
  // carregarLiquidacoes (capturado em closures de focus/callbacks) lia valores
  // congelados do primeiro render (modoViz=false, idViz=null) mesmo com o
  // Context já em visualização. A ref é atualizada a cada render, então
  // qualquer closure lê o valor fresco.
  const vizRef = useRef({ modo: false, id: null as string | null, data: null as string | null });
  vizRef.current = {
    modo: liqCtx.modoVisualizacao,
    id: liqCtx.liquidacaoIdVisualizacao,
    data: liqCtx.dataVisualizacao,
  };

  useFocusEffect(useCallback(() => {
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.log('🔎 [LiqScreen] FOCUS → vai carregar. ctxViz=', vizRef.current.modo, vizRef.current.id);
    }
    carregarLiquidacoes();
  }, [liqCtx.modoVisualizacao, liqCtx.liquidacaoIdVisualizacao]));

  // Listener de conectividade
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(state => {
      setIsConnected(state.isConnected ?? true);
    });
    return () => unsubscribe();
  }, []);

  const carregarLiquidacoes = async () => {
    if (!vendedor) return;

    try {
      // Buscar todas liquidações dos últimos 60 dias
      const dataInicio = new Date();
      dataInicio.setDate(dataInicio.getDate() - 60);
      
      const { data, error } = await supabase
        .from('liquidacoes_diarias')
        .select('*')
        .eq('rota_id', vendedor.rota_id)
        .gte('data_abertura', dataInicio.toISOString())
        .order('data_abertura', { ascending: false });

      if (!error && data) {
        carregouLiqRef.current = true;
        setFalhaCarga(false);
        setTodasLiquidacoes(data);
        // ⭐ FIX: se está em MODO VISUALIZAÇÃO (fonte da verdade = Context, que
        // sobrevive à remontagem da tela), NÃO sobrescrever com a liquidação
        // aberta. Ao voltar para Home visualizando o dia 15, carregar a
        // liquidação do dia 15 — não a aberta (28). Sem isso, o banner diz
        // "visualizando 15" mas o card mostra a aberta (bizarrice).
        const vizAtivo = vizRef.current.modo;
        const vizLiqId = vizRef.current.id;
        if (typeof __DEV__ !== 'undefined' && __DEV__) {
          console.log('🔎 [LiqScreen] carregar:', { vizAtivo, vizLiqId, naLista: !!data.find(l => l.id === vizLiqId) });
        }
        if (vizAtivo && vizLiqId) {
          let liqViz = data.find(l => l.id === vizLiqId);
          // A lista traz só ~60 dias por data_abertura; a liquidação visualizada
          // pode estar fora desse range. Se não achou na lista, busca direto
          // por id — NUNCA cair na aberta enquanto em modo visualização.
          if (!liqViz) {
            const { data: vizData } = await supabase
              .from('liquidacoes_diarias')
              .select('*')
              .eq('id', vizLiqId)
              .maybeSingle();
            if (vizData) liqViz = vizData;
          }
          if (liqViz) {
            if (typeof __DEV__ !== 'undefined' && __DEV__) {
              console.log('🔎 [LiqScreen] USA_VIZ → setLiquidacao', liqViz.id, liqViz.data_liquidacao);
            }
            setLiquidacao(liqViz);
            if (!modoVisualizacao) setModoVisualizacaoLocal(true);
            if (vizRef.current.data && !dataVisualizacao) {
              const [y, m, d] = vizRef.current.data.split('-').map(Number);
              setDataVisualizacaoLocal(new Date(y, m - 1, d));
            }
            return; // não cai no fluxo da aberta
          }
        }
        // Encontrar liquidação ativa: ABERTO, ABERTA ou REABERTO
        const aberta = data.find(l => {
          const s = l.status?.toUpperCase();
          return s === 'ABERTO' || s === 'ABERTA' || s === 'REABERTO' || s === 'REABERTA';
        });
        setLiquidacao(aberta || null);
        
        // Se não tem liquidação ativa, mostrar calendário para escolher data
        if (!aberta && !modoVisualizacao) {
          setMostrarCalendario(true);
        }
      } else {
        // ⚠ Falha NÃO é "não há liquidação". Antes zerava aqui, e ao voltar de
        // outro app — primeira consulta antes de a sessão renovar — a tela
        // piscava "Nenhuma liquidação aberta" (Julio, 09/11/2026). Fica o que
        // estava; se nunca houve carga boa, a tela pede para tentar de novo.
        if (!carregouLiqRef.current) setFalhaCarga(true);
      }

      // Buscar saldo da conta da rota (será usado como caixa inicial automático)
      const { data: contaData } = await supabase
        .from('contas')
        .select('id, saldo_atual')
        .eq('rota_id', vendedor.rota_id)
        .eq('tipo_conta', 'ROTA')
        .eq('status', 'ATIVA')
        .maybeSingle();
      
      if (contaData) {
        setContaRota(contaData);
      }
    } catch (error) {
      console.error('Erro ao carregar liquidações:', error);
      if (!carregouLiqRef.current) setFalhaCarga(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Busca os pedidos de abertura dos últimos 60 dias para marcar no calendário.
  const carregarSolicitacoesAbertura = useCallback(async () => {
    if (!vendedor?.rota_id) return;
    const desde = new Date();
    desde.setDate(desde.getDate() - 60);
    const { data, error } = await supabase
      .from('solicitacoes_autorizacao')
      .select('data_solicitada, status, created_at, expira_em')
      .eq('rota_id', vendedor.rota_id)
      .in('tipo_solicitacao', ['ABERTURA_RETROATIVA', 'ABERTURA_DIAS_FALTANTES'])
      .not('data_solicitada', 'is', null)
      .gte('created_at', desde.toISOString())
      .order('created_at', { ascending: true });
    if (error) { console.error('Erro ao carregar solicitações de abertura:', error); return; }

    const agora = Date.now();
    const m = new Map<string, string>();
    // Prioridade por dia: aprovação VÁLIDA > pedido pendente > aprovação
    // expirada > rejeitado. Antes vencia o primeiro registro aprovado da lista,
    // que é o mais ANTIGO — com três aprovações para o mesmo dia, o calendário
    // se guiava pela mais vencida e ignorava as posteriores.
    const PESO: Record<string, number> = { APROVADO: 4, PENDENTE: 3, EXPIRADO: 2, REJEITADO: 1 };
    for (const r of (data || [])) {
      const k = String((r as any).data_solicitada).substring(0, 10);
      let estado = String((r as any).status || '');
      if (estado === 'APROVADO') {
        const expira = (r as any).expira_em ? new Date((r as any).expira_em).getTime() : null;
        // Sem expira_em tratamos como válida — é o comportamento antigo, e a
        // RPC decide de qualquer forma no momento do toque.
        if (expira !== null && expira <= agora) estado = 'EXPIRADO';
      }
      const atual = m.get(k);
      if (!atual || (PESO[estado] ?? 0) > (PESO[atual] ?? 0)) m.set(k, estado);
    }
    setSolicAberturaPorDia(m);
  }, [vendedor?.rota_id]);

  useEffect(() => { carregarSolicitacoesAbertura(); }, [carregarSolicitacoesAbertura]);

  // Enquanto o calendário está na tela, o vendedor normalmente está ESPERANDO
  // a autorização — e nada reconsultava com a tela já montada, obrigando a
  // sair e voltar. Ref para não recriar o intervalo a cada render nem capturar
  // uma closure velha de carregarLiquidacoes (que não é useCallback).
  const recarregarCalendarioRef = useRef<() => void>(() => {});
  recarregarCalendarioRef.current = () => {
    carregarLiquidacoes();
    carregarSolicitacoesAbertura();
  };

  // Realtime: o contexto carimba solicitacoesUpdatedAt a cada evento em
  // solicitacoes_autorizacao da rota. A aprovação do admin chega em segundos,
  // sem o cobrador tocar em nada.
  useEffect(() => {
    if (!liqCtx.solicitacoesUpdatedAt) return;
    recarregarCalendarioRef.current();
  }, [liqCtx.solicitacoesUpdatedAt]);

  // ⭐ O mesmo para a própria liquidação: reabertura, fechamento ou abertura
  // feitas pelo admin no painel.
  //
  // Esta tela mantém cópia própria (`liquidacao`, `todasLiquidacoes`), e o
  // Realtime do contexto só recarregava o contexto. A reabertura só aparecia
  // quando a tela era remontada — o "entrar em Home e voltar" que o campo
  // reportou duas vezes. Faltava este carimbo, simétrico ao de solicitações.
  useEffect(() => {
    if (!liqCtx.liquidacaoUpdatedAt) return;
    console.log('🔄 [LiquidacaoScreen] liquidação mudou no servidor, recarregando');
    recarregarCalendarioRef.current();
  }, [liqCtx.liquidacaoUpdatedAt]);

  // Rede de segurança do Realtime, não o caminho principal: em 3G instável a
  // subscription cai sem avisar. Intervalo folgado justamente por ser fallback
  // — era 20s quando o polling era a única forma de saber.
  useEffect(() => {
    if (!mostrarCalendario) return;
    const id = setInterval(() => recarregarCalendarioRef.current(), 120000);
    return () => clearInterval(id);
  }, [mostrarCalendario]);

  const onRefresh = () => {
    setRefreshing(true);
    carregarLiquidacoes();
    carregarSolicitacoesAbertura();
    // Esta tela mantém a própria cópia da liquidação (state local), enquanto a
    // ClientesScreen lê a do contexto. Sem sincronizar as duas, o vendedor
    // atualizava aqui, via o status novo (ex.: REABERTO), ia para Clientes e
    // encontrava a versão velha — foi o que gerou o "naveguei entre as telas
    // várias vezes e não atualizou".
    liqCtx.recarregarTudo();
  };

  // ==================== CALENDÁRIO ====================
  const gerarDiasDoMes = (): DiaCalendario[] => {
    const dias: DiaCalendario[] = [];
    const primeiroDia = new Date(anoAtual, mesAtual, 1);
    const diaSemanaInicio = primeiroDia.getDay();
    const ultimoDia = new Date(anoAtual, mesAtual + 1, 0);
    const totalDias = ultimoDia.getDate();

    // Dias do mês anterior
    const ultimoDiaMesAnterior = new Date(anoAtual, mesAtual, 0).getDate();
    for (let i = diaSemanaInicio - 1; i >= 0; i--) {
      const dia = ultimoDiaMesAnterior - i;
      const data = new Date(anoAtual, mesAtual - 1, dia);
      dias.push({ data, diaNumero: dia, mesAtual: false, ehHoje: false, ehFuturo: data > hoje, liquidacao: null });
    }

    // Dias do mês atual
    for (let dia = 1; dia <= totalDias; dia++) {
      const data = new Date(anoAtual, mesAtual, dia);
      data.setHours(0, 0, 0, 0);
      const ehHoje = data.getTime() === hoje.getTime();
      const ehFuturo = data > hoje;
      const liq = todasLiquidacoes.find(l => {
        // Usa data_liquidacao (DATE puro, sem timezone) como fonte primária.
        // Fallback para data_abertura pegando só YYYY-MM-DD (sem conversão UTC).
        const rawStr = l.data_liquidacao
          ? String(l.data_liquidacao).substring(0, 10)
          : String(l.data_abertura).substring(0, 10);
        const [y, m, d] = rawStr.split('-').map(Number);
        const dataLiq = new Date(y, m - 1, d); // construtor local, sem UTC
        return dataLiq.getTime() === data.getTime();
      }) || null;
      dias.push({ data, diaNumero: dia, mesAtual: true, ehHoje, ehFuturo, liquidacao: liq });
    }

    // Dias do próximo mês
    const diasRestantes = 42 - dias.length;
    for (let dia = 1; dia <= diasRestantes; dia++) {
      const data = new Date(anoAtual, mesAtual + 1, dia);
      dias.push({ data, diaNumero: dia, mesAtual: false, ehHoje: false, ehFuturo: data > hoje, liquidacao: null });
    }

    return dias;
  };

  const irMesAnterior = () => {
    if (ehMuitoAntigo) return;
    if (mesAtual === 0) { setMesAtual(11); setAnoAtual(anoAtual - 1); }
    else { setMesAtual(mesAtual - 1); }
  };

  const irProximoMes = () => {
    if (ehMesAtualOuFuturo) return;
    if (mesAtual === 11) { setMesAtual(0); setAnoAtual(anoAtual + 1); }
    else { setMesAtual(mesAtual + 1); }
  };

  const handleClickDia = async (dia: DiaCalendario) => {
    console.log('handleClickDia chamada:', dia.diaNumero, dia.mesAtual, dia.ehFuturo, dia.liquidacao?.status);
    
    if (!dia.mesAtual || dia.ehFuturo) {
      console.log('Retornando: dia não é do mês atual ou é futuro');
      return;
    }
    
    if (dia.liquidacao) {
      const status = dia.liquidacao.status?.toUpperCase();
      console.log('Dia tem liquidação, status:', status);
      
      // ABERTO/ABERTA/REABERTO: pode editar.
      // REABERTO é dia de trabalho como qualquer outro — o vendedor lança
      // movimentos e fecha normalmente (o fechamento usa a RPC própria de
      // reabertura). Antes esta tela forçava "visualização apenas", enquanto
      // o contexto, a nova venda e a tela de Clientes já aceitavam REABERTO.
      if (status === 'ABERTO' || status === 'ABERTA' || status === 'REABERTO' || status === 'REABERTA') {
        setLiquidacao(dia.liquidacao);
        setModoVisualizacao(false);
        setDataVisualizacao(null);
        setDadosVisualizacao(null);
        setMostrarCalendario(false);
        return;
      }
      
      // FECHADO/APROVADO: visualização com dados da liquidação
      setLiquidacao(dia.liquidacao);
      setModoVisualizacao(true);
      setDataVisualizacao(dia.data);
      liqCtx.setLiquidacaoIdVisualizacao(dia.liquidacao.id); // id da viz, explícito
      setDadosVisualizacao(null);
      setMostrarCalendario(false);
    } else {
      console.log('Dia SEM liquidação, validando abertura...');
      // Dia sem liquidação - preparar data para validação
      const dataStr = `${dia.data.getFullYear()}-${String(dia.data.getMonth()+1).padStart(2,'0')}-${String(dia.data.getDate()).padStart(2,'0')}`;
      console.log('Data formatada:', dataStr, 'ehHoje:', dia.ehHoje);
      
      // Validar abertura (hoje ou retroativa)
      const podeAbrir = await validarAbertura(dia.ehHoje ? null : dataStr);
      console.log('Resultado validarAbertura:', podeAbrir);
      
      if (podeAbrir) {
        // Pode abrir - mostrar modal de iniciar
        setDataRetroativa(dia.ehHoje ? null : dataStr);
        setMostrarSeletorData(false);
        carregarDatasOcupadas();
        setSalvando(false);
        setModalIniciarVisible(true);
      }
      // Se não pode abrir, a função validarAbertura já mostrou o modal/alert apropriado
    }
  };

  const handleAbrirCalendario = () => {
    setMostrarCalendario(true);
  };

  const handleFecharCalendario = () => {
    // Volta para a liquidação aberta (se existir)
    const aberta = todasLiquidacoes.find(l => {
      const s = l.status?.toUpperCase();
      return s === 'ABERTO' || s === 'ABERTA';
    });
    if (aberta) {
      setLiquidacao(aberta);
      setModoVisualizacao(false);
      setDataVisualizacao(null);
      setDadosVisualizacao(null);
      setMostrarCalendario(false);
    }
  };

  // === FutureRouteView Functions ===
  const enterFutureView = async (data: Date) => {
    setModoVisualizacao(true);
    setDataVisualizacao(data);
    setMostrarCalendario(false);
    
    // Buscar dados da rota para a data selecionada
    if (!vendedor) return;
    setLoadingVisualizacao(true);
    try {
      const dataFiltro = chaveData(data);
      const { data: clientesDia, error } = await supabase
        .from('vw_clientes_rota_dia')
        .select('*')
        .eq('rota_id', vendedor.rota_id)
        .eq('data_vencimento', dataFiltro);

      if (!error && clientesDia) {
        const total = clientesDia.length;
        const ativos = clientesDia.filter((c: any) => c.status_dia !== 'PAGO').length;
        setDadosVisualizacao({
          totalClientes: total,
          clientesAtivos: ativos,
          clientesInativos: total - ativos,
          clientesList: clientesDia,
        });
      } else {
        setDadosVisualizacao({ totalClientes: 0, clientesAtivos: 0, clientesInativos: 0, clientesList: [] });
      }
    } catch (err) {
      console.error('Erro ao buscar dados de visualização:', err);
      setDadosVisualizacao({ totalClientes: 0, clientesAtivos: 0, clientesInativos: 0, clientesList: [] });
    } finally {
      setLoadingVisualizacao(false);
    }
  };

  const exitFutureView = () => {
    setModoVisualizacao(false);
    setDataVisualizacao(null);
    setDadosVisualizacao(null);
    setMostrarCalendario(true); // Volta ao calendário, NÃO para hoje
  };

  const handleVoltarHoje = () => {
    setModoVisualizacao(false);
    setDataVisualizacao(null);
    setDadosVisualizacao(null);
    const aberta = todasLiquidacoes.find(l => l.status === 'ABERTO' || l.status === 'ABERTA');
    setLiquidacao(aberta || null);
    if (!aberta) setMostrarCalendario(true);
  };

  const getCorDia = (dia: DiaCalendario) => {
    if (!dia.mesAtual || !dia.liquidacao) return styles.diaSemRegistro;
    const status = dia.liquidacao.status?.toUpperCase();
    if (status === 'ABERTO' || status === 'ABERTA') return styles.diaAberto;
    if (status === 'REABERTO' || status === 'REABERTA') return styles.diaReaberto;
    if (status === 'FECHADO' || status === 'FECHADA') return styles.diaFechado;
    if (status === 'APROVADO' || status === 'APROVADA') return styles.diaAprovado;
    return styles.diaSemRegistro;
  };

  const getIconeDia = (dia: DiaCalendario) => {
    if (!dia.mesAtual || !dia.liquidacao) return '⊘';
    const status = dia.liquidacao.status?.toUpperCase();
    if (status === 'ABERTO' || status === 'ABERTA') return '○';
    if (status === 'REABERTO' || status === 'REABERTA') return '⟳';
    return '✓';
  };

  // ==================== FORMATADORES ====================
  // `\u00A0` e espaco NAO-SEPARAVEL, e nao enfeite: com espaco comum,
  // "$ 1.900,00" quebra no espaco quando a coluna aperta e o vendedor ve
  // so o "$", com o numero numa segunda linha. O cifrao e o valor sao uma
  // coisa so e nao podem ser separados por quebra de linha.
  const formatarMoeda = (valor: number | null) => {
    if (valor === null || valor === undefined) return '$\u00A00,00';
    return moedaJunta(valor);
  };

  const formatarMoedaCompacta = (valor: number | null) => {
    if (valor === null || valor === undefined) return '$\u00A00';
    return moedaJunta(valor, 0);
  };

  // ⚠ NAO VOLTE A POR `adjustsFontSizeToFit` AQUI.
  //
  // Estava exatamente neste lugar, com `numberOfLines: 1` e
  // `minimumFontScale: 0.7`, e foi o que fez o texto encolher de forma
  // imprevisivel no aparelho do Julio. Dois motivos: no Android a medicao
  // e inconsistente dentro de coluna `flex: 1` sem largura fixa, e
  // `minimumFontScale` -- o unico freio -- e SO DO iOS, entao no Android o
  // piso e o que o sistema quiser.
  //
  // O que resolve e o outro lado: nao deixar a fonte CRESCER. Por padrao o
  // `Text` do React Native multiplica o tamanho pela escala de fonte do
  // SISTEMA, que o usuario poe em 1,3x ou mais nas Configuracoes de
  // acessibilidade. Num cartao de tres colunas com dinheiro, 1,3x ja
  // estoura -- e isso explica por que a mesma tela cabe num aparelho e nao
  // cabe no outro, com a mesma largura.
  //
  // `maxFontSizeMultiplier` e prop estavel e previsivel, e limita o
  // crescimento sem desligar acessibilidade (o que `allowFontScaling={false}`
  // faria). E sem `numberOfLines` o pior caso passa a ser DUAS LINHAS em
  // vez de texto cortado -- feio e legivel em vez de bonito e errado.
  const tetoDeFonte = { maxFontSizeMultiplier: 1.2 };

  const formatarData = (data: string | Date | null) => {
    if (!data) return '-';
    // Trata strings 'YYYY-MM-DD' (sem hora) sem cair na armadilha do UTC
    if (typeof data === 'string') {
      const datePart = data.substring(0, 10); // pega YYYY-MM-DD
      const partes = datePart.split('-');
      if (partes.length === 3) {
        const [ano, mes, dia] = partes;
        return `${dia}/${mes}/${ano}`;
      }
    }
    return dataBr(data);
  };

  // ATENCAO: o resumo do contexto e do dia que o CONTEXTO carregou, e esta
  // tela pode estar mostrando OUTRO dia (visualizacao retroativa) — o
  // contexto so segue a liquidacao ABERTA. Sem esta guarda, um dia fechado
  // exibiria os numeros de outro dia, que e exatamente a classe de erro que
  // este trabalho veio consertar. Quando nao casa, a tela mostra "—" em vez
  // de um numero errado.
  const resumoValido = !!liquidacao?.id && liqCtx.liquidacaoAtual?.id === liquidacao.id;
  const rd = liqCtx.resumoDia;

  const clientesPagaram = rd.doDiaPagaram + rd.vencidosPagaram;
  const clientesNaLista = rd.doDiaTotal + rd.vencidosTotal;

  // Efetividade derivada dos dois grupos, e nao de `clientes_nao_pagos`. O
  // campo gravado nao e confiavel: ver a nota em clientesLiquidacaoRepo.
  const calcularEfetividade = () => {
    if (!resumoValido || clientesNaLista === 0) return null;
    return Math.round((clientesPagaram / clientesNaLista) * 100);
  };

  const calcularTotalClientes = () => {
    if (!liquidacao) return 0;
    return (liquidacao.clientes_iniciais || 0) + 
           (liquidacao.clientes_novos || 0) + 
           (liquidacao.clientes_renovados || 0) + 
           (liquidacao.clientes_renegociados || 0) - 
           (liquidacao.clientes_cancelados || 0) - (liquidacao.clientes_quitados || 0);
  };

  // ==================== HANDLERS ====================
  const carregarDatasOcupadas = async () => {
    if (!vendedor) return;
    try {
      const { data } = await supabase
        .from('liquidacoes_diarias')
        .select('data_liquidacao, data_abertura')
        .eq('vendedor_id', vendedor.id)
        .eq('rota_id', vendedor.rota_id)
        .gte('data_abertura', new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString());
      const ocupadas = new Set<string>();
      (data || []).forEach((l: any) => {
        const d = l.data_liquidacao?.substring(0, 10) || l.data_abertura?.substring(0, 10);
        if (d) ocupadas.add(d);
      });
      setDatasOcupadas(ocupadas);
    } catch {}
  };

  // ==================== VALIDAÇÃO DE ABERTURA ====================
  const validarAbertura = async (dataLiquidacao: string | null): Promise<boolean> => {
    console.log('validarAbertura chamada, vendedor:', vendedor?.id, 'data:', dataLiquidacao);
    
    if (!vendedor) {
      console.log('Vendedor não disponível!');
      return false;
    }
    
    try {
      console.log('Chamando RPC fn_validar_abertura_liquidacao...');
      const { data, error } = await supabase.rpc('fn_validar_abertura_liquidacao', {
        p_vendedor_id: vendedor.id,
        p_rota_id: vendedor.rota_id,
        p_data_abertura: dataLiquidacao,
      });

      console.log('Resposta RPC:', { data, error });

      if (error) {
        console.error('Erro na validação:', error);
        showAlert('Erro', mensagemErro(error, 'Não foi possível validar a abertura.'));
        return false;
      }

      const resultado = Array.isArray(data) ? data[0] : data;
      console.log('Resultado processado:', resultado);

      if (!resultado) {
        showAlert('Erro', 'Resposta inválida da validação');
        return false;
      }

      // Pode abrir sem restrições
      if (resultado.pode_abrir) {
        console.log('Pode abrir!');
        return true;
      }

      // Requer autorização - verificar se já existe QUALQUER solicitação de abertura pendente
      if (resultado.requer_autorizacao) {
        console.log('Requer autorização, verificando se já existe solicitação de abertura pendente...');
        
        // Só COMPARA e EXIBE, contra a solicitação pendente que a consulta
        // abaixo acha — não grava. Quem grava manda NULL e deixa
        // fn_criar_solicitacao_autorizacao decidir pelo fuso da EMPRESA.
        //
        // ⚠ Daí uma lacuna conhecida: `chaveData` usa o relógio do APARELHO.
        // Se o fuso do celular diferir do da empresa, esta comparação pode
        // discordar por um dia do que o banco gravou. Some quando a tela
        // passar a pedir o dia operacional ao servidor.
        const dataSolicitadaNova = dataLiquidacao || chaveData();

        // Verificar se já existe QUALQUER solicitação de ABERTURA pendente (retroativa ou dias faltantes)
        const { data: solicitacaoExistente, error: erroBusca } = await supabase
          .from('solicitacoes_autorizacao')
          .select('id, data_solicitada, tipo_solicitacao, created_at')
          .eq('vendedor_id', vendedor.id)
          .in('tipo_solicitacao', ['ABERTURA_RETROATIVA', 'ABERTURA_DIAS_FALTANTES'])
          .eq('status', 'PENDENTE')
          .maybeSingle();

        if (erroBusca) {
          console.error('Erro ao verificar solicitação existente:', erroBusca);
        }

        if (solicitacaoExistente) {
          console.log('Já existe solicitação de abertura pendente:', solicitacaoExistente);
          
          // Verificar se é o MESMO dia
          const dataExistenteStr = solicitacaoExistente.data_solicitada; // "2026-03-25"
          
          if (dataExistenteStr === dataSolicitadaNova) {
            // MESMO DIA - apenas avisar que já existe, sem opção de substituir
            const [ano, mes, dia] = dataExistenteStr.split('-');
            const dataFormatada = `${dia}/${mes}/${ano.slice(-2)}`;
            
            showAlert(
              language === 'pt-BR' ? 'Solicitação Pendente' : 'Solicitud Pendiente',
              language === 'pt-BR' 
                ? `Já existe uma solicitação de abertura pendente para o dia ${dataFormatada}. Aguarde a aprovação do supervisor.`
                : `Ya existe una solicitud de apertura pendiente para el día ${dataFormatada}. Espere la aprobación del supervisor.`
            );
            return false;
          }
          
          // DIAS DIFERENTES - oferecer substituição
          // Formatar a data da solicitação existente
          const [ano, mes, dia] = dataExistenteStr.split('-');
          const dataExistenteFormatada = `${dia}/${mes}/${ano.slice(-2)}`;
          
          // Formatar a data nova
          const [anoNovo, mesNovo, diaNovo] = dataSolicitadaNova.split('-');
          const dataNovaFormatada = `${diaNovo}/${mesNovo}/${anoNovo.slice(-2)}`;

          // Abrir modal de confirmação de substituição
          setSubstituirInfo({
            solicitacaoAnteriorId: solicitacaoExistente.id,
            dataAnterior: dataExistenteFormatada,
            dataNova: dataNovaFormatada,
            resultadoValidacao: resultado,
            dataLiquidacao: dataLiquidacao,
          });
          setModalSubstituirVisible(true);
          return false;
        }

        // Não existe pendente - abrir modal para criar
        console.log('Abrindo modal de solicitação...');
        setValidacaoInfo({
          tipo: resultado.tipo_bloqueio,
          mensagem: resultado.mensagem,
          diasFaltantes: resultado.dias_faltantes || [],
          dataSolicitada: dataLiquidacao,
        });
        setMotivoSolicitacao('');
        setModalValidacaoVisible(true);
        return false;
      }

      // Bloqueio sem opção de solicitar (já existe, domingo, feriado, liquidação aberta)
      console.log('Bloqueio definitivo:', resultado.mensagem);
      showAlert('Não permitido', resultado.mensagem);
      return false;

    } catch (error: any) {
      console.error('Erro catch na validação:', error);
      showAlert('Erro', mensagemErro(error, 'Erro ao validar abertura'));
      return false;
    }
  };

  const handleEnviarSolicitacao = async () => {
    if (!vendedor || !validacaoInfo) return;
    
    if (!motivoSolicitacao.trim()) {
      showAlert('Atenção', language === 'pt-BR' ? 'Informe o motivo da solicitação' : 'Informe el motivo de la solicitud');
      return;
    }

    setEnviandoSolicitacao(true);
    try {
      const tipoSolicitacao = validacaoInfo.tipo === 'ABERTURA_RETROATIVA' 
        ? 'ABERTURA_RETROATIVA' 
        : 'ABERTURA_DIAS_FALTANTES';

      // Abertura RETROATIVA manda o dia escolhido; abertura de HOJE manda
      // NULL de propósito, e quem decide é fn_criar_solicitacao_autorizacao
      // com fn_data_hoje_rota — o fuso da EMPRESA.
      //
      // Aqui havia `|| chaveData()`, e antes dele `|| toISOString()`. Os dois
      // leem o relógio do APARELHO: o segundo virava o dia às 21h (UTC−3) e
      // foi o defeito que o Julio relatou em 04/11/2026; o primeiro acerta o
      // dia local, mas o local do celular, que não é necessariamente o da
      // rota. O dia operacional não sai do aparelho — ver "A liquidação é a
      // régua do tempo" no CLAUDE.md.
      const dataSolicitada = validacaoInfo.dataSolicitada;

      const { data, error } = await supabase.rpc('fn_criar_solicitacao_autorizacao', {
        p_vendedor_id: vendedor.id,
        p_rota_id: vendedor.rota_id,
        p_tipo_solicitacao: tipoSolicitacao,
        p_motivo: motivoSolicitacao.trim(),
        p_data_solicitada: dataSolicitada,
      });

      if (error) throw error;

      const resultado = Array.isArray(data) ? data[0] : data;

      if (!resultado?.sucesso) {
        showAlert('Erro', resultado?.mensagem || 'Não foi possível criar solicitação');
        return;
      }

      // Sucesso - fechar modal e mostrar mensagem
      setModalValidacaoVisible(false);
      setValidacaoInfo(null);
      setMotivoSolicitacao('');
      
      showAlert(t.validacaoAguardando, t.validacaoAguardandoMsg);

    } catch (error: any) {
      console.error('Erro ao criar solicitação:', error);
      showAlert('Erro', mensagemErro(error, 'Não foi possível enviar solicitação'));
    } finally {
      setEnviandoSolicitacao(false);
    }
  };

  const handleConfirmarSubstituicao = async () => {
    if (!substituirInfo) return;

    setProcessandoSubstituicao(true);
    try {
      // Cancelar a solicitação anterior
      const { error: erroCancelar } = await supabase
        .from('solicitacoes_autorizacao')
        .update({ status: 'CANCELADO' })
        .eq('id', substituirInfo.solicitacaoAnteriorId);

      if (erroCancelar) {
        console.error('Erro ao cancelar solicitação anterior:', erroCancelar);
        showAlert('Erro', 'Não foi possível cancelar a solicitação anterior');
        return;
      }

      // Fechar modal de substituição
      setModalSubstituirVisible(false);

      // Abrir modal para criar nova solicitação
      setValidacaoInfo({
        tipo: substituirInfo.resultadoValidacao.tipo_bloqueio,
        mensagem: substituirInfo.resultadoValidacao.mensagem,
        diasFaltantes: substituirInfo.resultadoValidacao.dias_faltantes || [],
        dataSolicitada: substituirInfo.dataLiquidacao,
      });
      setMotivoSolicitacao('');
      setModalValidacaoVisible(true);
      setSubstituirInfo(null);

    } catch (error: any) {
      console.error('Erro ao substituir solicitação:', error);
      showAlert('Erro', mensagemErro(error, 'Não foi possível substituir a solicitação'));
    } finally {
      setProcessandoSubstituicao(false);
    }
  };


// Pedido de abertura ainda sem resposta para OUTRO dia.
//
// É aqui que ele vira contradição: foi feito porque não havia dia aberto, e
// agora se abre outro. Sem esta pergunta ele fica PENDENTE para sempre — a
// limpeza de solicitações mora no FECHAMENTO, e pedido sem liquidação não tem
// a que se prender. Ver sql/2026-09-21_solicitacao_abertura_conflito.sql.
const confirmarConflitoAbertura = (
  conflitos: ConflitoAbertura[],
  dataAbrindo: string,
): Promise<boolean> =>
  new Promise(resolve => {
    const dias = conflitos.map(c => diaCurto(c.data_solicitada)).join(', ');
    Alert.alert(
      'Solicitação pendente',
      `Você pediu para abrir ${dias} e ainda não houve resposta.

` +
      `Abrir ${dataAbrindo} agora cancela esse pedido.`,
      [
        { text: 'Esperar a resposta', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Abrir e cancelar o pedido', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: false },
    );
  });

  const handleIniciarDia = async () => {
    if (!vendedor) {
      showAlert('Erro', 'Dados do vendedor não carregados. Feche e reabra o app.');
      return;
    }
    if (salvando) return;
    const valorCaixaInicial = contaRota?.saldo_atual || 0;

    const conflitos = await buscarConflitos(vendedor.rota_id, dataRetroativa || null);
    if (conflitos.length > 0) {
      const seguir = await confirmarConflitoAbertura(
        conflitos,
        dataRetroativa ? diaCurto(dataRetroativa) : 'o dia de hoje',
      );
      if (!seguir) return;
      await encerrarConflitos(conflitos, vendedor.user_id || null);
    }

    setSalvando(true);
    try {
      const { data, error } = await supabase.rpc('fn_abrir_liquidacao_diaria', {
        p_vendedor_id: vendedor.id,
        p_rota_id: vendedor.rota_id,
        p_caixa_inicial: valorCaixaInicial,
        p_user_id: vendedor.user_id,
        p_latitude: null,
        p_longitude: null,
        p_precisao_gps: null,
        p_data_liquidacao: dataRetroativa || null,
      });

      if (error) throw error;

      const resultado = Array.isArray(data) ? data[0] : data;

      if (!resultado?.success) {
        showAlert('Não foi possível abrir', resultado?.message || 'Erro desconhecido');
        return;
      }

      setModalIniciarVisible(false);
      setMostrarCalendario(false);
      setModoVisualizacao(false);
      setDataRetroativa(null);
      await carregarLiquidacoes();
      showAlert('Sucesso', 'Dia iniciado com sucesso!');
    } catch (error: any) {
      Alert.alert('Não foi possível iniciar o dia', mensagemErro(error, 'Tente de novo em instantes.'));
    } finally {
      setSalvando(false);
    }
  };

  // ══ SOLICITAÇÕES ABERTAS NA ROTA, ANTES DE FECHAR ═══════════════════════
  // Pedido do campo (25/09/2026), decisão do Mauricio (19/11/2026): pendente
  // trava o fechamento; aprovada e ainda não usada só avisa, todo dia, até
  // ser usada ou cancelada. Cancelar APAGA (com dupla confirmação) — marcar
  // como rejeitada diria que o vendedor rejeitou, e não foi o caso. A régua é
  // do banco (fn_solicitacoes_do_fechamento), a mesma do web.
  const handleEncerrarDia = async () => {
    if (!liquidacao || !vendedor) return;
    const rotaId = (liquidacao as any).rota_id || vendedor.rota_id;
    setFechando(true);
    setFechandoEtapa('processando');
    try {
      const { data, error } = await supabase.rpc('fn_solicitacoes_do_fechamento', { p_rota_id: rotaId });
      if (error) throw error;
      const lista = (Array.isArray(data) ? data : []) as PendenciaFechamento[];
      if (lista.length > 0) {
        setPendenciasFechamento(lista);
        setFechando(false);
        setFechandoEtapa('pendencias');
        return;
      }
    } catch (e) {
      // Sem a lista não se fecha: fechar por cima de pendência é o defeito
      // que esta tela existe para impedir.
      setFechando(false);
      setFechandoEtapa('confirmar');
      showAlert('Erro', mensagemErro(e, 'Não foi possível verificar as solicitações da rota'));
      return;
    }
    await executarEncerramento();
  };

  const cancelarPendenciasEFechar = () => {
    const titulo = 'Cancelar todas';
    const msg = language === 'es'
      ? 'Las solicitudes serán ELIMINADAS: no quedará registro de ellas y tendrán que hacerse de nuevo. ¿Continuar?'
      : 'As solicitações serão APAGADAS: não ficará registro delas e terão de ser refeitas. Continuar?';
    const confirmar = async () => {
      setFechando(true);
      setFechandoEtapa('processando');
      try {
        const rotaId = (liquidacao as any)?.rota_id || vendedor?.rota_id;
        const { data, error } = await supabase.rpc('fn_cancelar_solicitacoes_do_fechamento', { p_rota_id: rotaId, p_ids: null });
        if (error) throw error;
        const r = Array.isArray(data) ? data[0] : data;
        if (!r?.sucesso) throw new Error(r?.mensagem || 'Erro ao cancelar solicitações');
      } catch (e) {
        setFechando(false);
        setFechandoEtapa('confirmar');
        showAlert('Erro', mensagemErro(e, 'Não foi possível cancelar as solicitações'));
        return;
      }
      await executarEncerramento();
    };
    if (Platform.OS === 'web') { if (window.confirm(titulo + '\n\n' + msg)) confirmar(); return; }
    Alert.alert(titulo, msg, [
      { text: language === 'es' ? 'Volver' : 'Voltar', style: 'cancel' },
      { text: language === 'es' ? 'Eliminar y cerrar' : 'Apagar e encerrar', style: 'destructive', onPress: confirmar },
    ]);
  };

  const executarEncerramento = async () => {
    if (!liquidacao || !vendedor) return;

    setFechando(true);
    setFechandoEtapa('processando');
    try {
      // Dia reaberto fecha pela RPC própria — mesma regra do webapp
      // (liquidacao/page.tsx: status === 'REABERTO' ? reaberta : diaria).
      const statusLiq = liquidacao.status?.toUpperCase();
      const ehReaberta = statusLiq === 'REABERTO' || statusLiq === 'REABERTA';
      const nomeRpc = ehReaberta ? 'fn_fechar_liquidacao_reaberta' : 'fn_fechar_liquidacao_diaria';

      if (!vendedor.user_id) {
        throw new Error('Vendedor sem user_id vinculado — não é possível fechar. Refaça o login.');
      }

      console.log('🔒 Fechando liquidação:', { rpc: nomeRpc, liquidacao_id: liquidacao.id, status: statusLiq });

      const { data, error } = await supabase.rpc(nomeRpc, {
        p_liquidacao_id: liquidacao.id,
        p_user_id: vendedor.user_id,
        p_observacoes: 'Fechamento via App Mobile'
      });

      if (error) {
        console.error('❌ Erro na RPC', nomeRpc, error);
        throw new Error(`${nomeRpc}: ${error.message || 'falha desconhecida'}`);
      }

      const resultado = Array.isArray(data) ? data[0] : data;
      
      if (!resultado || !resultado.sucesso) {
        throw new Error(resultado?.mensagem || 'Erro ao fechar liquidação');
      }

      // Etapa 2: Gerando extrato
      setFechandoEtapa('gerando');

      // Guardar dados para extrato
      setLiqFechadaId(liquidacao.id);
      setLiqFechadaCaixaInicial(liquidacao.caixa_inicial || 0);
      setLiqFechadaCaixaFinal(resultado.caixa_final || 0);
      
      await new Promise(r => setTimeout(r, 600));
      
      // Fechar modal de progresso e abrir extrato direto
      // NÃO recarregar liquidações agora - esperar fechar extrato
      setModalFecharVisible(false);
      setFechando(false);
      setFechandoEtapa('confirmar');
      setExtratoFechamentoVisible(true);
    } catch (error: any) {
      setFechando(false);
      setFechandoEtapa('confirmar');
      // showAlert e não Alert.alert: no alvo web o Alert do react-native-web
      // é no-op e o erro sumia sem nenhuma mensagem na tela.
      console.error('❌ Falha ao encerrar o dia:', error);
      showAlert('Erro', mensagemErro(error, 'Não foi possível encerrar o dia'));
    }
  };

  const handleFecharExtrato = () => {
    setExtratoFechamentoVisible(false);
    setLiqFechadaId(null);
    // Agora sim recarregar - vai mostrar calendário suavemente
    carregarLiquidacoes();
  };

  // isAberto/isReaberto seguem separados só para a identidade visual
  // (cor do card, ícone e badge distinguem um dia reaberto).
  const isAberto = liquidacao?.status?.toUpperCase() === 'ABERTO' || liquidacao?.status?.toUpperCase() === 'ABERTA';
  const isReaberto = liquidacao?.status?.toUpperCase() === 'REABERTO' || liquidacao?.status?.toUpperCase() === 'REABERTA';

  // Pode editar e encerrar: ABERTO ou REABERTO, fora do modo visualização
  const podeEditar = (isAberto || isReaberto) && !modoVisualizacao;

  // ==================== LOADING ====================
  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#3B82F6" />
      </View>
    );
  }

  // ==================== RENDER CALENDÁRIO ====================
  // A chave YYYY-MM-DD agora vem de `chaveData`, em utils/formato: os mesmos
  // campos LOCAIS da Date, nunca toISOString. Estava definida só aqui, e era
  // justamente o cálculo que faltava no caminho da solicitação de abertura —
  // lá o fallback era `toISOString()`, e por isso a solicitação nascia com a
  // data de amanhã depois das 19h na Colômbia.

  /**
   * O único alerta que importa: a solicitação de abertura MAIS RECENTE que
   * ainda não virou liquidação.
   *
   * Só uma, e não uma de cada estado: uma autorização antiga que o vendedor
   * nunca usou vira histórico assim que ele pede outro dia. Empilhar avisos
   * (18/07, 31/07, 20/08…) afogava justamente o que exige ação agora.
   * Dia já aberto sai daqui — o pedido cumpriu seu papel.
   */
  const alertaSolic = (() => {
    const abertos = new Set(
      todasLiquidacoes.map(l =>
        String((l as any).data_liquidacao || l.data_abertura).substring(0, 10),
      ),
    );
    const candidatos: { data: string; status: string }[] = [];
    solicAberturaPorDia.forEach((status, data) => {
      if (abertos.has(data)) return;
      // Negado não alerta. Expirado alerta: o vendedor precisa saber que a
      // autorização caducou, senão toca no dia e leva o pedido de nova
      // autorização sem explicação.
      if (status !== 'PENDENTE' && status !== 'APROVADO' && status !== 'EXPIRADO') return;
      candidatos.push({ data, status });
    });
    candidatos.sort((a, b) => a.data.localeCompare(b.data));
    return candidatos.length ? candidatos[candidatos.length - 1] : null;
  })();

  /** Cor do pulso do dia, ou null. Pisca apenas o dia do alerta vigente. */
  const corPulso = (dia: DiaCalendario): string | null => {
    if (!dia.mesAtual || dia.liquidacao || !alertaSolic) return null;
    if (chaveData(dia.data) !== alertaSolic.data) return null;
    if (alertaSolic.status === 'APROVADO') return '#10B981';   // verde: pode abrir
    if (alertaSolic.status === 'EXPIRADO') return '#EF4444';   // vermelho: caducou
    return '#F59E0B';                                          // âmbar: aguardando
  };

  // Texto abaixo do calendário: o piscar sozinho não diz o que fazer.
  const avisoSolic = (() => {
    if (!alertaSolic) return null;
    const p = alertaSolic.data.split('-');
    const dm = `${p[2]}/${p[1]}`;
    if (alertaSolic.status === 'APROVADO') {
      return {
        cor: '#10B981',
        texto: language === 'pt-BR'
          ? `Dia ${dm} autorizado — toque no dia para abrir.`
          : `Día ${dm} autorizado — toque el día para abrir.`,
      };
    }
    // A autorização vale 24h a partir da aprovação. Dizer só "não autorizado"
    // faria o vendedor pedir de novo sem entender que já havia sido liberado.
    if (alertaSolic.status === 'EXPIRADO') {
      return {
        cor: '#EF4444',
        texto: language === 'pt-BR'
          ? `Autorização do dia ${dm} expirou — toque no dia para solicitar de novo.`
          : `La autorización del día ${dm} expiró — toque el día para solicitar de nuevo.`,
      };
    }
    return {
      cor: '#F59E0B',
      texto: language === 'pt-BR'
        ? `Dia ${dm} com solicitação em aberto — aguarde a autorização.`
        : `Día ${dm} con solicitud abierta — espere la autorización.`,
    };
  })();

  if (mostrarCalendario) {
    const diasDoMes = gerarDiasDoMes();
    
    return (
      <View style={styles.container}>
        {/* Botão fixo: Fechar calendário e voltar à liquidação aberta */}
        {todasLiquidacoes.some(l => { const s = l.status?.toUpperCase(); return s === 'ABERTO' || s === 'ABERTA'; }) && (
          <TouchableOpacity style={styles.fecharCalendarioBtn} onPress={handleFecharCalendario}>
            <Text style={styles.fecharCalendarioIcon}>←</Text>
            <Text style={styles.fecharCalendarioText}>{t.fecharCalendario}</Text>
          </TouchableOpacity>
        )}

        <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
          {/* Info Card */}
          <View style={styles.infoCard}>
            <Text style={styles.infoTitulo}>📅 {t.selecioneData}</Text>
            <Text style={styles.infoTexto}>{t.semLiquidacaoCalendario}</Text>
          </View>

          {/* Calendário */}
          <View style={styles.calendarioCard}>
            <View style={styles.mesHeader}>
              <TouchableOpacity onPress={irMesAnterior} style={styles.mesNavBtn} disabled={ehMuitoAntigo}>
                <Text style={[styles.mesNavText, ehMuitoAntigo && { color: '#D1D5DB' }]}>‹</Text>
              </TouchableOpacity>
              <Text style={styles.mesTitulo}>{t.meses[mesAtual]} {anoAtual}</Text>
              <TouchableOpacity onPress={irProximoMes} style={styles.mesNavBtn} disabled={ehMesAtualOuFuturo}>
                <Text style={[styles.mesNavText, ehMesAtualOuFuturo && { color: '#D1D5DB' }]}>›</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.diasSemanaRow}>
              {t.diasSemana.map((dia, index) => (
                <View key={index} style={[styles.diaSemanaCell, { width: '14.2857%' }]}>
                  <Text style={styles.diaSemanaText}>{dia}</Text>
                </View>
              ))}
            </View>

            <View 
              style={styles.diasGrid}
            >
              {diasDoMes.map((dia, index) => {
                return (
                <TouchableOpacity
                  key={index}
                  style={[styles.diaCell, { width: '14.2857%' }, dia.ehHoje && styles.diaCellHoje]}
                  onPress={() => handleClickDia(dia)}
                  disabled={!dia.mesAtual || dia.ehFuturo}
                >
                  {/* Alerta pulsante do pedido de abertura. Some assim que o
                      dia é aberto — a partir daí valem as cores normais de
                      aberto/fechado/reaberto. Antes isto era uma borda
                      colorida, que colidia com o verde de "Aberto" da legenda
                      e tornava o calendário ilegível. */}
                  {corPulso(dia) && (
                    <Animated.View
                      style={[
                        styles.diaPulso,
                        { backgroundColor: corPulso(dia) as string,
                          opacity: pulso.interpolate({ inputRange: [0, 1], outputRange: [0.12, 0.55] }) },
                      ]}
                    />
                  )}
                  <Text style={[
                    styles.diaNumero,
                    !dia.mesAtual && styles.diaNumeroOutroMes,
                    dia.ehHoje && styles.diaNumeroHoje,
                    dia.ehFuturo && dia.mesAtual && { color: '#D1D5DB' },
                  ]}>
                    {dia.diaNumero}
                  </Text>
                  
                  {dia.mesAtual && !dia.ehFuturo && (
                    <View style={[styles.diaIndicador, getCorDia(dia)]}>
                      <Text style={[
                        styles.diaIcone,
                        dia.liquidacao?.status?.toUpperCase() === 'ABERTO' && styles.iconeAberto,
                        (dia.liquidacao?.status?.toUpperCase() === 'REABERTO' || dia.liquidacao?.status?.toUpperCase() === 'REABERTA') && styles.iconeReaberto,
                        (dia.liquidacao?.status?.toUpperCase() === 'FECHADO' || dia.liquidacao?.status?.toUpperCase() === 'APROVADO') && styles.iconeFechado,
                      ]}>
                        {getIconeDia(dia)}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
                );
              })}
            </View>

            {/* Legenda */}
            <View style={styles.legenda}>
              <Text style={styles.legendaTitulo}>{t.legenda}</Text>
              <View style={styles.legendaItens}>
                <View style={styles.legendaItem}>
                  <View style={[styles.legendaCor, styles.legendaCorAberto]} />
                  <Text style={styles.legendaTexto}>{t.legendaAberto}</Text>
                </View>
                <View style={styles.legendaItem}>
                  <View style={[styles.legendaCor, styles.legendaCorFechado]} />
                  <Text style={styles.legendaTexto}>{t.legendaFechado}</Text>
                </View>
                <View style={styles.legendaItem}>
                  <View style={[styles.legendaCor, styles.legendaCorReaberto]} />
                  <Text style={styles.legendaTexto}>{language === 'pt-BR' ? 'Reaberto' : 'Reabierto'}</Text>
                </View>
                <View style={styles.legendaItem}>
                  <View style={[styles.legendaCor, styles.legendaCorSemRegistro]} />
                  <Text style={styles.legendaTexto}>{t.legendaSemRegistro}</Text>
                </View>
              </View>

              {/* Explica o que o dia piscando significa e o que fazer. */}
              {avisoSolic && (
                <View style={styles.avisoSolicBox}>
                  <View style={styles.avisoSolicLinha}>
                    <Animated.View
                      style={[
                        styles.avisoSolicPonto,
                        { backgroundColor: avisoSolic.cor,
                          opacity: pulso.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) },
                      ]}
                    />
                    <Text style={[styles.avisoSolicTx, { color: avisoSolic.cor }]}>{avisoSolic.texto}</Text>
                  </View>
                </View>
              )}
            </View>
          </View>

          <View style={{ height: 100 }} />
        </ScrollView>

        {/* Extrato pós-fechamento (também no calendário) */}
        {liqFechadaId && (
          <ModalExtrato
            visible={extratoFechamentoVisible}
            onClose={handleFecharExtrato}
            liquidacaoId={liqFechadaId}
            caixaInicial={liqFechadaCaixaInicial}
            caixaFinal={liqFechadaCaixaFinal}
            rotaNome={(vendedor as any)?.rota_nome || ''}
            vendedorNomeExterno={vendedor?.nome || ''}
          />
        )}

        {/* Modal Iniciar Dia (também no calendário) */}
        <Modal visible={modalIniciarVisible} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>{t.iniciarDia}</Text>

              {dataRetroativa && (
                <View style={{ backgroundColor: '#FEF3C7', borderRadius: 8, padding: 10, marginBottom: 14, borderWidth: 1, borderColor: '#FDE68A', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ fontSize: 13, color: '#92400E' }}>⚠ {t.avisoRetroativo} {dataRetroativa.split('-').reverse().join('/')}</Text>
                </View>
              )}

              <View style={styles.caixaInicialInfo}>
                <Text style={styles.caixaInicialInfoIcon}>ℹ️</Text>
                <Text style={styles.caixaInicialInfoText}>{t.infoSaldoConta}</Text>
              </View>
              <View style={styles.caixaInicialReadOnly}>
                <Text style={styles.caixaInicialLabel}>{t.caixaInicialAutomatico}</Text>
                <Text style={styles.caixaInicialValor}>{formatarMoeda(contaRota?.saldo_atual || 0)}</Text>
              </View>

              <View style={styles.modalButtons}>
                <TouchableOpacity style={styles.modalButtonCancel} onPress={() => { setModalIniciarVisible(false); setDataRetroativa(null); }}>
                  <Text style={styles.modalButtonCancelText}>{t.cancelar}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.modalButtonConfirm} onPress={handleIniciarDia} disabled={salvando}>
                  {salvando ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.modalButtonConfirmText}>{t.confirmar}</Text>}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Modal de Solicitação de Autorização (também no calendário) */}
        <Modal
          visible={modalValidacaoVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setModalValidacaoVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, styles.modalContentRolavel]}>
              <Text style={styles.modalTitle}>🔒 {t.validacaoTitulo}</Text>
              {/* ⚠ O miolo ROLA e os botões ficam FORA dele. A lista de dias
                  faltantes não tem teto: em 03/11/2026, ao abrir o dia 3 com
                  35 dias em aberto, o cartão passou da tela nas DUAS pontas
                  (o overlay centraliza) e Enviar/Cancelar ficaram abaixo da
                  borda, sem rolagem nenhuma -- o app prendia com o modal
                  aberto e sem saída.
                  Os botões NÃO entram no ScrollView de propósito: com o
                  teclado aberto eles têm de continuar à vista. */}
              <ScrollView style={styles.modalCorpoRolavel} keyboardShouldPersistTaps="handled">
              
              {/* Tipo de bloqueio */}
              <View style={[styles.modalAtencao, { marginBottom: 16 }]}>
                <Text style={styles.modalAtencaoText}>
                  {validacaoInfo?.tipo === 'ABERTURA_RETROATIVA' 
                    ? t.validacaoRetroativa 
                    : t.validacaoDiasFaltantes}
                </Text>
              </View>
              
              {/* Dias faltantes (se houver) */}
              {validacaoInfo?.diasFaltantes && validacaoInfo.diasFaltantes.length > 0 && (
                <View style={{ backgroundColor: '#FEF3C7', padding: 12, borderRadius: 8, marginBottom: 16 }}>
                  {validacaoInfo.diasFaltantes.map((dataStr, idx) => {
                    const [ano, mes, dia] = dataStr.split('-');
                    const dataObj = new Date(parseInt(ano), parseInt(mes) - 1, parseInt(dia));
                    const diasSemanaFull = language === 'pt-BR' 
                      ? ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
                      : ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
                    const diaSemana = diasSemanaFull[dataObj.getDay()];
                    const anoShort = ano.slice(-2);
                    return (
                      <Text key={idx} style={{ fontSize: 13, color: '#92400E', marginBottom: 2 }}>
                        {dia}/{mes}/{anoShort} {diaSemana}
                      </Text>
                    );
                  })}
                </View>
              )}
              
              {/* Campo de motivo */}
              <Text style={styles.modalLabel}>{t.validacaoMotivo}</Text>
              <TextInput
                style={{
                  backgroundColor: '#F3F4F6',
                  borderRadius: 8,
                  padding: 12,
                  fontSize: 14,
                  color: '#1F2937',
                  minHeight: 80,
                  textAlignVertical: 'top',
                  marginBottom: 20,
                }}
                placeholder={t.validacaoMotivoPlaceholder}
                placeholderTextColor="#9CA3AF"
                value={motivoSolicitacao}
                onChangeText={setMotivoSolicitacao}
                multiline
                numberOfLines={3}
              />
              </ScrollView>
              
              {/* Botões */}
              <View style={styles.modalButtons}>
                <TouchableOpacity 
                  style={styles.modalButtonCancel}
                  onPress={() => {
                    setModalValidacaoVisible(false);
                    setValidacaoInfo(null);
                    setMotivoSolicitacao('');
                  }}
                >
                  <Text style={styles.modalButtonCancelText}>{t.cancelar}</Text>
                </TouchableOpacity>
                
                <TouchableOpacity 
                  style={[styles.modalButtonConfirm, styles.modalButtonAmber, enviandoSolicitacao && { opacity: 0.6 }]}
                  onPress={handleEnviarSolicitacao}
                  disabled={enviandoSolicitacao}
                >
                  {enviandoSolicitacao ? (
                    <ActivityIndicator size="small" color="#FFF" />
                  ) : (
                    <Text style={styles.modalButtonConfirmText}>{t.validacaoEnviar}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Modal de Confirmação de Substituição de Solicitação (também no calendário) */}
        <Modal
          visible={modalSubstituirVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setModalSubstituirVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>⚠️ {language === 'pt-BR' ? 'Solicitação Pendente' : 'Solicitud Pendiente'}</Text>
              
              <Text style={[styles.modalDescricao, { marginBottom: 16, textAlign: 'center' }]}>
                {language === 'pt-BR' 
                  ? `Já existe uma solicitação pendente para o dia ${substituirInfo?.dataAnterior}.`
                  : `Ya existe una solicitud pendiente para el día ${substituirInfo?.dataAnterior}.`}
              </Text>
              
              <Text style={[styles.modalDescricao, { marginBottom: 20, textAlign: 'center', fontWeight: '600' }]}>
                {language === 'pt-BR' 
                  ? `Deseja cancelar a anterior e criar uma nova para o dia ${substituirInfo?.dataNova}?`
                  : `¿Desea cancelar la anterior y crear una nueva para el día ${substituirInfo?.dataNova}?`}
              </Text>
              
              {/* Botões */}
              <View style={styles.modalButtons}>
                <TouchableOpacity 
                  style={styles.modalButtonCancel}
                  onPress={() => {
                    setModalSubstituirVisible(false);
                    setSubstituirInfo(null);
                  }}
                >
                  <Text style={styles.modalButtonCancelText}>
                    {language === 'pt-BR' ? 'Não, manter' : 'No, mantener'}
                  </Text>
                </TouchableOpacity>
                
                <TouchableOpacity 
                  style={[styles.modalButtonConfirm, { backgroundColor: '#DC2626' }, processandoSubstituicao && { opacity: 0.6 }]}
                  onPress={handleConfirmarSubstituicao}
                  disabled={processandoSubstituicao}
                >
                  {processandoSubstituicao ? (
                    <ActivityIndicator size="small" color="#FFF" />
                  ) : (
                    <Text style={styles.modalButtonConfirmText}>
                      {language === 'pt-BR' ? 'Sim, substituir' : 'Sí, reemplazar'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // ==================== RENDER PRINCIPAL ====================
  return (
    <View style={styles.container}>
      {/* Banner Visualização */}
      {modoVisualizacao && (
        <View style={styles.bannerVisualizacao}>
          <View style={styles.bannerConteudo}>
            <Text style={styles.bannerIcone}>⚠️</Text>
            <View style={styles.bannerTextos}>
              <Text style={styles.bannerTitulo}>{language === 'pt-BR' ? 'Modo Visualização' : 'Modo Visualización'}</Text>
              <Text style={styles.bannerSubtexto}>
                {t.visualizando} {dataVisualizacao ? formatarData(dataVisualizacao) : ''}
              </Text>
            </View>
          </View>
          <View style={styles.bannerBotoes}>
            <TouchableOpacity style={styles.bannerBtnSair} onPress={exitFutureView}>
              <Text style={styles.bannerBtnSairText}>{language === 'pt-BR' ? 'Sair' : 'Salir'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.bannerBtnHoje} onPress={handleVoltarHoje}>
              <Text style={styles.bannerBtnHojeText}>{t.voltarHoje}</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <ScrollView
        style={styles.content}
        refreshControl={!modoVisualizacao ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
        showsVerticalScrollIndicator={false}
      >
        {liquidacao ? (
          <>
            {/* Card Vendedor + Status */}
            <View style={[styles.card, styles.cardVendedor, { borderTopColor: isReaberto ? '#F59E0B' : isAberto ? '#10B981' : '#EF4444' }]}>
              <View style={styles.vendedorRow}>
                <View style={styles.avatar}><Text style={styles.avatarText}>👤</Text></View>
                <Text style={styles.vendedorNome}>{vendedor?.nome}</Text>
              </View>
              
              <View style={styles.statusRow}>
                <View style={styles.dataContainer}>
                  <Text style={styles.statusIcon}>{isAberto ? '🔓' : isReaberto ? '🔄' : '🔒'}</Text>
                  <Text style={styles.dataText}>{formatarData(liquidacao.data_liquidacao || liquidacao.data_abertura)}</Text>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: isReaberto ? '#FEF3C7' : isAberto ? '#D1FAE5' : '#FEE2E2' }]}>
                  <Text style={[styles.statusText, { color: isReaberto ? '#D97706' : isAberto ? '#047857' : '#DC2626' }]}>
                    {isReaberto ? 'REABERTO' : isAberto ? t.aberto : t.fechado}
                  </Text>
                </View>
              </View>

              {/* Aviso REABERTO */}
              {isReaberto && (
                <View style={styles.avisoReaberto}>
                  <Text style={styles.avisoReabertoText}>⚠️ Dia reaberto pelo admin. Apenas visualização - novos movimentos vão para a liquidação aberta.</Text>
                </View>
              )}

              {/* NOTAS - Label clicável */}
              <TouchableOpacity style={styles.notasLabel} onPress={() => setModalNotasVisible(true)} activeOpacity={0.7}>
                <Text style={styles.notasLabelIcon}>📝</Text>
                <Text style={styles.notasLabelText}>{t.notas}</Text>
                {notasCount > 0 && (
                  <View style={styles.notasBadge}>
                    <Text style={styles.notasBadgeText}>{notasCount}</Text>
                  </View>
                )}
                <Text style={styles.notasLabelArrow}>›</Text>
              </TouchableOpacity>

              {/* BOTÃO VER OUTRAS DATAS - AGORA COM onPress! */}
              <TouchableOpacity style={styles.verDatasButton} onPress={handleAbrirCalendario}>
                <Text style={styles.verDatasText}>{t.verOutrasDatas}</Text>
              </TouchableOpacity>
            </View>

            {/* Card Meta/Atual/Progresso */}
            {(() => {
              const meta = liquidacao.valor_esperado_dia || 0;
              // A META E SO DAS PARCELAS QUE VENCEM NO DIA — regra petrea
              // (Mauricio, 21/10/2026). Antes aqui estava
              // `valor_recebido_dia`, que soma TODO pagamento: parcela
              // atrasada e quitacao (que paga parcelas futuras) inflavam o
              // percentual contra um denominador que so conta o dia. Medido
              // em 20/10/2026: 391 de 749 liquidacoes passavam de 100%, com
              // maximo de 9010%.
              const recebido = resumoValido ? rd.recebidoDoDia : null;
              const percentual = (recebido !== null && meta > 0) ? Math.round((recebido / meta) * 100) : null;
              const corProgresso = percentual === null ? '#9CA3AF'
                : percentual >= 100 ? '#10B981' : percentual >= 70 ? '#3B82F6' : percentual >= 40 ? '#F59E0B' : '#EF4444';
              return (
                <View style={styles.card}>
                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <Text style={styles.metaLabel} {...tetoDeFonte}>{t.meta}</Text>
                      <Text style={styles.metaValue} {...tetoDeFonte}>{formatarMoeda(meta)}</Text>
                    </View>
                    <View style={styles.metaItem}>
                      <Text style={styles.metaLabel} {...tetoDeFonte}>{t.atual}</Text>
                      <Text style={[styles.metaValue, { color: corProgresso }]} {...tetoDeFonte}>{recebido === null ? '—' : formatarMoeda(recebido)}</Text>
                    </View>
                    <View style={styles.metaItem}>
                      <Text style={styles.metaLabel} {...tetoDeFonte}>{t.progresso}</Text>
                      <Text style={[styles.metaValue, { color: corProgresso }]} {...tetoDeFonte}>{percentual === null ? '—' : percentual + '%'}</Text>
                    </View>
                  </View>
                  <View style={styles.progressBar}>
                    <View style={[styles.progressFill, { width: `${Math.min(percentual ?? 0, 100)}%`, backgroundColor: corProgresso }]} />
                  </View>
                  {/* O dinheiro que entrou e a meta NAO espera. Sem esta linha
                      o vendedor some com o que cobrou de atraso, que e
                      justamente o trabalho extra do dia. */}
                  {resumoValido && (rd.recebidoVencidas > 0 || rd.recebidoFuturas > 0) && (
                    <Text style={styles.metaExtra}>
                      + {formatarMoeda(rd.recebidoVencidas + rd.recebidoFuturas)} {t.deOutroDia}
                    </Text>
                  )}
                </View>
              );
            })()}

            {/* Resumo de Clientes */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>{t.resumoClientes}</Text>
              {/* DOIS GRUPOS, e nao um total — decisao do Mauricio em
                  21/10/2026. E a mesma divisao do filtro 'dia' / 'atrasados'
                  de ClientesScreen, pela mesma regua (ver ResumoDoDia), para
                  as duas telas nunca discordarem. */}
              {resumoValido ? (
                <>
                  <View style={styles.clienteRow}><Text style={styles.clienteLabel}>{t.clientesDoDia}</Text><Text style={styles.clienteValue}>{rd.doDiaPagaram}/{rd.doDiaTotal}</Text></View>
                  <View style={styles.clienteRow}><Text style={styles.clienteLabel}>{t.clientesVencidos}</Text><Text style={styles.clienteValue}>{rd.vencidosPagaram}/{rd.vencidosTotal}</Text></View>
                </>
              ) : (
                <View style={styles.clienteRow}><Text style={styles.clienteLabel}>{t.clientesIniciais}</Text><Text style={styles.clienteValue}>{liquidacao.clientes_iniciais || 0}</Text></View>
              )}
              <View style={styles.clienteRow}><Text style={styles.clienteLabel}>{t.clientesNovos}</Text><Text style={styles.clienteValue}>{liquidacao.clientes_novos || 0}</Text></View>
              <View style={styles.clienteRow}><Text style={styles.clienteLabel}>{t.clientesRenovados}</Text><Text style={styles.clienteValue}>{liquidacao.clientes_renovados || 0}</Text></View>
              <View style={styles.clienteRow}><Text style={styles.clienteLabel}>{t.clientesRenegociados}</Text><Text style={styles.clienteValue}>{liquidacao.clientes_renegociados || 0}</Text></View>
              <View style={styles.clienteRow}><Text style={styles.clienteLabel}>{t.clientesQuitados}</Text><Text style={styles.clienteValue}>{(liquidacao as any).clientes_quitados || 0}</Text></View>
              <View style={[styles.clienteRow, styles.clienteRowTotal]}><Text style={styles.clienteLabelTotal}>{t.totalClientes}</Text><Text style={styles.clienteValueTotal}>{calcularTotalClientes()}</Text></View>
            </View>

            {/* Controles Financeiros */}
            <Text style={styles.sectionTitleOutside}>{t.controlesFinanceiros}</Text>

            {/* Caixa */}
            <TouchableOpacity style={[styles.card, styles.cardCaixa]} onPress={() => setModalExtratoVisible(true)} activeOpacity={0.7}>
              <View style={styles.financeiroContent}>
                <View style={styles.financeiroTexto}>
                  <Text style={styles.financeiroLabel} {...tetoDeFonte}>{t.caixa}</Text>
                  <Text style={styles.financeiroValor} {...tetoDeFonte}>{formatarMoeda(liquidacao.caixa_final || liquidacao.caixa_inicial)}</Text>
                  <Text style={styles.financeiroDetalhe} {...tetoDeFonte}>{t.inicial} {formatarMoeda(liquidacao.caixa_inicial)}</Text>
                </View>
                <View style={styles.indicadorVerde} />
              </View>
            </TouchableOpacity>

            {/* Pagamentos */}
            <TouchableOpacity style={[styles.card, styles.cardPagamentos]} onPress={() => setModalPagamentosVisible(true)} activeOpacity={0.7}>
              <View style={styles.financeiroContent}>
                <View style={styles.financeiroTexto}>
                  <Text style={styles.financeiroLabel} {...tetoDeFonte}>{t.pagamentos}</Text>
                  <Text style={styles.financeiroValor} {...tetoDeFonte}>{resumoValido ? clientesPagaram : ((liquidacao as any).clientes_pagos || 0)} {t.pagos}</Text>
                  <Text style={styles.financeiroDetalhe} {...tetoDeFonte}>{t.naoPagos} {resumoValido ? Math.max(0, clientesNaLista - clientesPagaram) : ((liquidacao as any).clientes_nao_pagos || 0)} | {t.efetividade} {calcularEfetividade() === null ? '—' : calcularEfetividade() + '%'}</Text>
                  <Text style={[styles.financeiroDetalhe, { color: '#059669', fontWeight: '600', marginTop: 2 }]} {...tetoDeFonte}>{t.recebido || 'Recebido:'} {formatarMoeda(totalParcelasPagas)}</Text>
                </View>
                <View style={styles.indicadorVermelho} />
              </View>
            </TouchableOpacity>

            {/* Outras Operações */}
            <Text style={styles.sectionTitleOutside}>{t.outrasOperacoes}</Text>
            <View style={styles.operacoesRow}>
              <TouchableOpacity style={[styles.operacaoCard, styles.operacaoVendas]} onPress={() => setModalVendasVisible(true)} activeOpacity={0.7}>
                <Text style={styles.opLabelVerde}>{t.vendas}</Text>
                <Text style={styles.opValorVerde} {...tetoDeFonte}>{formatarMoedaCompacta(vendasReal)}</Text>
                <Text style={styles.opDetalheVerde}>{qtdVendasReal} emp.</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.operacaoCard, styles.operacaoReceitas]} onPress={() => setModalReceitasVisible(true)} activeOpacity={0.7}>
                <Text style={styles.opLabelAzul}>{t.receitas}</Text>
                <Text style={styles.opValorAzul} {...tetoDeFonte}>{formatarMoedaCompacta(receitasFinanceiras.total)}</Text>
                <Text style={styles.opDetalheAzul}>{receitasFinanceiras.qtd} lanç.</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.operacaoCard, styles.operacaoDespesas]} onPress={() => setModalDespesasVisible(true)} activeOpacity={0.7}>
                <Text style={styles.opLabelVermelho}>{t.despesas}</Text>
                <Text style={styles.opValorVermelho} {...tetoDeFonte}>{formatarMoedaCompacta(liquidacao.total_despesas_dia)}</Text>
                <Text style={styles.opDetalheVermelho}>{liquidacao.qtd_despesas_dia || 0} desp.</Text>
              </TouchableOpacity>
            </View>

            {/* Micro Seguro */}
            <TouchableOpacity style={styles.microSeguroCard} onPress={() => setModalMicroseguroVisible(true)} activeOpacity={0.7}>
              <View style={styles.microSeguroHeader}>
                <Text style={styles.microSeguroTitle}>{t.microSeguro}</Text>
                <Text style={styles.microSeguroArrow}>›</Text>
              </View>
              <View style={styles.microSeguroContent}>
                <View style={styles.microSeguroItem}>
                  <Text style={styles.microSeguroLabel}>{t.totalDoDia}</Text>
                  <Text style={styles.microSeguroValue}>{formatarMoeda(liquidacao.total_microseguro_dia)}</Text>
                </View>
                <View style={styles.microSeguroItem}>
                  <Text style={styles.microSeguroLabel}>{t.quantidade}</Text>
                  <Text style={styles.microSeguroValue}>{liquidacao.qtd_microseguros_dia || 0}</Text>
                </View>
              </View>
            </TouchableOpacity>

            {/* Botão Encerrar Dia */}
            <TouchableOpacity
              style={[styles.encerrarButton, (!podeEditar) && styles.encerrarButtonDisabled]}
              onPress={() => podeEditar && setModalFecharVisible(true)}
              disabled={!podeEditar || fechando}
            >
              {fechando ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Text style={styles.encerrarIcon}>{podeEditar ? '↩️' : '🔒'}</Text>
                  <Text style={styles.encerrarText}>{podeEditar ? t.encerrarDia : isReaberto ? 'REABERTO (Admin)' : t.diaEncerrado}</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        ) : modoVisualizacao ? (
          /* === MODO VISUALIZAÇÃO SEM LIQUIDAÇÃO === */
          <>
            {/* Card Info Visualização */}
            <View style={styles.cardVisualizacao}>
              <View style={styles.cardVisualizacaoHeader}>
                <Text style={styles.cardVisualizacaoIcone}>👁️</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardVisualizacaoTitulo}>
                    {language === 'pt-BR' ? 'Visualização de Rota' : 'Visualización de Ruta'}
                  </Text>
                  <Text style={styles.cardVisualizacaoData}>
                    {dataVisualizacao ? dataExtenso(dataVisualizacao, language) : ''}
                  </Text>
                </View>
              </View>
              <Text style={styles.cardVisualizacaoAviso}>
                {language === 'pt-BR' 
                  ? 'Nenhuma liquidação para esta data. Visualizando clientes e parcelas previstas.'
                  : 'Ninguna liquidación para esta fecha. Visualizando clientes y parcelas previstas.'}
              </Text>
            </View>

            {/* Totalizadores Dinâmicos */}
            {loadingVisualizacao ? (
              <View style={styles.loadingVisualizacao}>
                <ActivityIndicator size="small" color="#3B82F6" />
                <Text style={styles.loadingVisualizacaoText}>
                  {language === 'pt-BR' ? 'Carregando dados...' : 'Cargando datos...'}
                </Text>
              </View>
            ) : dadosVisualizacao ? (
              <>
                <View style={styles.totalizadoresRow}>
                  <View style={[styles.totalizadorCard, styles.totalizadorTotal]}>
                    <Text style={styles.totalizadorValor}>{dadosVisualizacao.totalClientes}</Text>
                    <Text style={styles.totalizadorLabel}>{language === 'pt-BR' ? 'Total' : 'Total'}</Text>
                  </View>
                  <View style={[styles.totalizadorCard, styles.totalizadorAtivo]}>
                    <Text style={[styles.totalizadorValor, { color: '#059669' }]}>{dadosVisualizacao.clientesAtivos}</Text>
                    <Text style={styles.totalizadorLabel}>{language === 'pt-BR' ? 'Ativos' : 'Activos'}</Text>
                  </View>
                  <View style={[styles.totalizadorCard, styles.totalizadorInativo]}>
                    <Text style={[styles.totalizadorValor, { color: '#DC2626' }]}>{dadosVisualizacao.clientesInativos}</Text>
                    <Text style={styles.totalizadorLabel}>{language === 'pt-BR' ? 'Inativos' : 'Inactivos'}</Text>
                  </View>
                </View>

                {/* Botão ver clientes */}
                <TouchableOpacity 
                  style={styles.verClientesBtn}
                  onPress={() => navigation.navigate('Clientes', { 
                    dataVisualizacao: dataVisualizacao?.toISOString(),
                    modoVisualizacao: true 
                  })}
                >
                  <Text style={styles.verClientesBtnIcon}>👥</Text>
                  <Text style={styles.verClientesBtnText}>
                    {language === 'pt-BR' ? 'Ver Clientes do Dia' : 'Ver Clientes del Día'}
                  </Text>
                  <Text style={styles.verClientesBtnArrow}>›</Text>
                </TouchableOpacity>

                {dadosVisualizacao.totalClientes === 0 && (
                  <View style={styles.semClientesCard}>
                    <Text style={styles.semClientesIcone}>📋</Text>
                    <Text style={styles.semClientesTexto}>
                      {language === 'pt-BR' 
                        ? 'Nenhum cliente com parcela prevista para esta data.'
                        : 'Ningún cliente con parcela prevista para esta fecha.'}
                    </Text>
                  </View>
                )}
              </>
            ) : null}

            {/* Botão Ver Outras Datas */}
            <TouchableOpacity style={[styles.verDatasButton, { marginTop: 12 }]} onPress={handleAbrirCalendario}>
              <Text style={styles.verDatasText}>{t.verOutrasDatas}</Text>
            </TouchableOpacity>
          </>
        ) : (
          falhaCarga ? (
            <View style={styles.semLiquidacao}>
              <Text style={styles.semLiquidacaoIcon}>📶</Text>
              <Text style={styles.semLiquidacaoText}>
                {language === 'es' ? 'No fue posible verificar el día' : 'Não foi possível verificar o dia'}
              </Text>
              <TouchableOpacity style={styles.iniciarButton} onPress={() => { setLoading(true); carregarLiquidacoes(); }}>
                <Text style={styles.iniciarText}>{language === 'es' ? 'Intentar de nuevo' : 'Tentar de novo'}</Text>
              </TouchableOpacity>
            </View>
          ) : (
          <View style={styles.semLiquidacao}>
            <Text style={styles.semLiquidacaoIcon}>📅</Text>
            <Text style={styles.semLiquidacaoText}>{t.nenhumaLiquidacao}</Text>
            <TouchableOpacity style={styles.iniciarButton} onPress={() => { setSalvando(false); setModalIniciarVisible(true); }}>
              <Text style={styles.iniciarText}>{t.iniciarDia}</Text>
            </TouchableOpacity>
          </View>
          )
        )}
        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Modal Iniciar Dia */}
      <Modal visible={modalIniciarVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>{t.iniciarDia}</Text>

            {/* Badge retroativo */}
            {dataRetroativa && (
              <View style={{ backgroundColor: '#FEF3C7', borderRadius: 8, padding: 10, marginBottom: 14, borderWidth: 1, borderColor: '#FDE68A', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 13, color: '#92400E' }}>⚠ {t.avisoRetroativo} {dataRetroativa.split('-').reverse().join('/')}</Text>
              </View>
            )}

            {/* Caixa inicial somente leitura */}
            <View style={styles.caixaInicialInfo}>
              <Text style={styles.caixaInicialInfoIcon}>ℹ️</Text>
              <Text style={styles.caixaInicialInfoText}>{t.infoSaldoConta}</Text>
            </View>
            <View style={styles.caixaInicialReadOnly}>
              <Text style={styles.caixaInicialLabel}>{t.caixaInicialAutomatico}</Text>
              <Text style={styles.caixaInicialValor}>{formatarMoeda(contaRota?.saldo_atual || 0)}</Text>
            </View>

            {/* Seletor de data retroativa — removido conforme solicitado */}

            <View style={styles.modalButtons}>
              <TouchableOpacity style={styles.modalButtonCancel} onPress={() => { setModalIniciarVisible(false); setDataRetroativa(null); setMostrarSeletorData(false); }}>
                <Text style={styles.modalButtonCancelText}>{t.cancelar}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalButtonConfirm} onPress={handleIniciarDia} disabled={salvando}>
                {salvando ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.modalButtonConfirmText}>{t.confirmar}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Fechar Dia */}
      <Modal visible={modalFecharVisible} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {fechandoEtapa === 'pendencias' ? (
              <>
                <Text style={styles.modalTitle}>{language === 'es' ? 'Solicitudes abiertas' : 'Solicitações abertas'}</Text>
                <Text style={styles.modalDescricao}>
                  {pendenciasFechamento.some(p => p.bloqueia)
                    ? (language === 'es'
                        ? 'Hay solicitudes PENDIENTES en esta ruta. El día solo se cierra después de que el supervisor las resuelva, o cancelándolas todas.'
                        : 'Há solicitações PENDENTES nesta rota. O dia só fecha depois que o supervisor as resolver, ou cancelando todas.')
                    : (language === 'es'
                        ? 'Hay autorizaciones aprobadas aún no utilizadas. Puede cerrar el día y seguirán valiendo, o cancelarlas todas.'
                        : 'Há autorizações aprovadas ainda não usadas. Você pode encerrar o dia e elas continuam valendo, ou cancelar todas.')}
                </Text>
                <ScrollView style={{ maxHeight: 260, marginBottom: 16 }}>
                  {pendenciasFechamento.map(p => (
                    <View key={p.id} style={styles.pendenciaRow}>
                      <View style={{ flex: 1, flexShrink: 1 }}>
                        <Text style={styles.pendenciaTipo}>{TIPO_SOLICITACAO_ROTULO[p.tipo_solicitacao]?.[language === 'es' ? 'es' : 'pt'] || p.tipo_solicitacao}</Text>
                        {!!p.cliente_nome && <Text style={styles.pendenciaCliente}>{p.cliente_nome}</Text>}
                        <Text style={styles.pendenciaData}>{p.data_solicitada ? dataBr(p.data_solicitada) : ''}{p.valor != null ? '  ·  ' + moedaJunta(Number(p.valor)) : ''}</Text>
                      </View>
                      <Text style={[styles.pendenciaBadge, p.bloqueia ? styles.pendenciaBadgePend : styles.pendenciaBadgeAprov]}>
                        {p.bloqueia ? (language === 'es' ? 'Pendiente' : 'Pendente') : (language === 'es' ? 'Aprobada' : 'Aprovada')}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
                <View style={styles.modalButtons}>
                  <TouchableOpacity style={styles.modalButtonCancel} onPress={() => { setModalFecharVisible(false); setFechandoEtapa('confirmar'); }}>
                    <Text style={styles.modalButtonCancelText}>{language === 'es' ? 'Volver' : 'Voltar'}</Text>
                  </TouchableOpacity>
                  {!pendenciasFechamento.some(p => p.bloqueia) && (
                    <TouchableOpacity style={[styles.modalButtonConfirm, styles.modalButtonAmber]} onPress={executarEncerramento}>
                      <Text style={styles.modalButtonConfirmText}>{language === 'es' ? 'Cerrar y mantener' : 'Encerrar e manter'}</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity style={[styles.modalButtonConfirm, styles.modalButtonRed]} onPress={cancelarPendenciasEFechar}>
                    <Text style={styles.modalButtonConfirmText}>Cancelar todas</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : fechandoEtapa === 'confirmar' ? (
              <>
                <Text style={styles.modalTitle}>{t.encerrarDia}</Text>
                <Text style={styles.modalDescricao}>{t.confirmarEncerramento}</Text>
                <View style={styles.modalAtencao}><Text style={styles.modalAtencaoText}>⚠️ {t.atencao}</Text></View>
                <View style={styles.modalButtons}>
                  <TouchableOpacity style={styles.modalButtonCancel} onPress={() => setModalFecharVisible(false)}>
                    <Text style={styles.modalButtonCancelText}>{t.cancelar}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.modalButtonConfirm, styles.modalButtonAmber]} onPress={handleEncerrarDia}>
                    <Text style={styles.modalButtonConfirmText}>{t.encerrarDia}</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <View style={{ alignItems: 'center', paddingVertical: 30 }}>
                <ActivityIndicator size="large" color="#F59E0B" style={{ marginBottom: 20 }} />
                <Text style={{ fontSize: 18, fontWeight: '700', color: '#1F2937', marginBottom: 8 }}>
                  {fechandoEtapa === 'processando' ? '🔒 Fechando liquidação...' : '📄 Gerando extrato...'}
                </Text>
                <Text style={{ fontSize: 14, color: '#6B7280', textAlign: 'center' }}>
                  {fechandoEtapa === 'processando' 
                    ? 'Calculando valores e validando caixa'
                    : 'Aguarde, preparando o comprovante'}
                </Text>
                {fechandoEtapa === 'gerando' && (
                  <Text style={{ fontSize: 12, color: '#9CA3AF', marginTop: 12 }}>✅ Liquidação fechada com sucesso</Text>
                )}
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Extrato pós-fechamento */}
      {liqFechadaId && (
        <ModalExtrato
          visible={extratoFechamentoVisible}
          onClose={handleFecharExtrato}
          liquidacaoId={liqFechadaId}
          caixaInicial={liqFechadaCaixaInicial}
          caixaFinal={liqFechadaCaixaFinal}
          rotaNome={(vendedor as any)?.rota_nome || ''}
          vendedorNomeExterno={vendedor?.nome || ''}
        />
      )}

      {/* Modais dos cards */}
      {liquidacao && (
        <>
          {/* REABERTO entra no `isLiquidacaoAberta`, e nao e detalhe:
              reabrir o dia existe PARA corrigir, entao esconder o
              "Resetar cliente" tira justamente a ferramenta do motivo da
              reabertura. Era o unico dos quatro modais que excluia
              REABERTO -- os tres ModalFinanceiro ja passavam os dois. E o
              banco sempre aceitou: fn_reset_cliente_liquidacao recusa so
              quem nao esta em ('ABERTO','REABERTO'). Julio, 27/10/2026. */}
          <ModalExtrato
            visible={modalExtratoVisible}
            onClose={() => { setModalExtratoVisible(false); setTimeout(() => carregarLiquidacoes(), 300); }}
            liquidacaoId={liquidacao.id}
            caixaInicial={liquidacao.caixa_inicial || 0}
            caixaFinal={liquidacao.caixa_final || liquidacao.caixa_inicial || 0}
            rotaNome={(vendedor as any)?.rota_nome || ''}
            vendedorNomeExterno={vendedor?.nome || ''}
            isLiquidacaoAberta={isAberto || isReaberto}
          />
          <ModalPagamentos
            visible={modalPagamentosVisible}
            onClose={() => setModalPagamentosVisible(false)}
            liquidacaoId={liquidacao.id}
            totalPagos={(liquidacao as any).clientes_pagos || 0}
            totalNaoPagos={(liquidacao as any).clientes_nao_pagos || 0}
          />
          <ModalFinanceiro
            visible={modalVendasVisible}
            onClose={() => setModalVendasVisible(false)}
            liquidacaoId={liquidacao.id}
            tipo="VENDAS"
            totalValor={vendasReal}
            totalQtd={qtdVendasReal}
            isLiquidacaoAberta={isAberto || isReaberto}
            onRefresh={carregarLiquidacoes}
            userId={vendedor?.user_id || null}
          />
          <ModalFinanceiro
            visible={modalReceitasVisible}
            onClose={() => setModalReceitasVisible(false)}
            liquidacaoId={liquidacao.id}
            tipo="RECEITAS"
            totalValor={receitasFinanceiras.total}
            totalQtd={receitasFinanceiras.qtd}
            isLiquidacaoAberta={isAberto || isReaberto}
            onRefresh={carregarLiquidacoes}
          />
          <ModalFinanceiro
            visible={modalDespesasVisible}
            onClose={() => setModalDespesasVisible(false)}
            liquidacaoId={liquidacao.id}
            tipo="DESPESAS"
            totalValor={liquidacao.total_despesas_dia || 0}
            totalQtd={liquidacao.qtd_despesas_dia || 0}
            isLiquidacaoAberta={isAberto || isReaberto}
            onRefresh={carregarLiquidacoes}
          />
          <ModalMicroseguro
            visible={modalMicroseguroVisible}
            onClose={() => setModalMicroseguroVisible(false)}
            liquidacaoId={liquidacao.id}
            totalValor={liquidacao.total_microseguro_dia || 0}
            totalQtd={liquidacao.qtd_microseguros_dia || 0}
          />

          <ModalNotasLista
            visible={modalNotasVisible}
            onClose={() => {
              setModalNotasVisible(false);
              supabase.rpc('fn_contar_notas_ativas', {
                p_rota_id: vendedor?.rota_id,
                p_liquidacao_id: liquidacao?.id || null,
                p_vendedor_id: vendedor?.id || null,
              }).then(({ data }) => {
                const res = Array.isArray(data) ? data[0] : data;
                setNotasCount(res?.total || 0);
              }, () => {});
            }}
            rotaId={vendedor?.rota_id || ''}
            empresaId={vendedor?.empresa_id || ''}
            vendedorId={vendedor?.id || ''}
            autorNome={vendedor?.nome || ''}
            autorTipo="VENDEDOR"
            liquidacaoId={liquidacao.id}
            liquidacaoStatus={liquidacao.status}
            dataReferencia={liquidacao.data_liquidacao || liquidacao.data_abertura?.split('T')[0]}
            lang={language}
            permitirCriar={true}
            obsLocalPadrao="Geral"
          />
        </>
      )}

      {/* Modal de Solicitação de Autorização */}
      <Modal
        visible={modalValidacaoVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalValidacaoVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, styles.modalContentRolavel]}>
            <Text style={styles.modalTitle}>🔒 {t.validacaoTitulo}</Text>
            {/* Mesma correção da cópia do calendário -- ver o comentário lá.
                ⚠ Este modal existe DUAS vezes no arquivo, uma em cada ramo
                de render (`mostrarCalendario` e o principal), com o mesmo
                `modalValidacaoVisible`. Quem mexer num tem de mexer no
                outro, senão o defeito volta por um dos dois caminhos. */}
            <ScrollView style={styles.modalCorpoRolavel} keyboardShouldPersistTaps="handled">
            
            {/* Tipo de bloqueio */}
            <View style={[styles.modalAtencao, { marginBottom: 16 }]}>
              <Text style={styles.modalAtencaoText}>
                {validacaoInfo?.tipo === 'ABERTURA_RETROATIVA' 
                  ? t.validacaoRetroativa 
                  : t.validacaoDiasFaltantes}
              </Text>
            </View>
            
            {/* Dias faltantes (se houver) */}
            {validacaoInfo?.diasFaltantes && validacaoInfo.diasFaltantes.length > 0 && (
              <View style={{ backgroundColor: '#FEF3C7', padding: 12, borderRadius: 8, marginBottom: 16 }}>
                {validacaoInfo.diasFaltantes.map((dataStr, idx) => {
                  const [ano, mes, dia] = dataStr.split('-');
                  const dataObj = new Date(parseInt(ano), parseInt(mes) - 1, parseInt(dia));
                  const diasSemanaFull = language === 'pt-BR' 
                    ? ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
                    : ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
                  const diaSemana = diasSemanaFull[dataObj.getDay()];
                  const anoShort = ano.slice(-2);
                  return (
                    <Text key={idx} style={{ fontSize: 13, color: '#92400E', marginBottom: 2 }}>
                      {dia}/{mes}/{anoShort} {diaSemana}
                    </Text>
                  );
                })}
              </View>
            )}
            
            {/* Campo de motivo */}
            <Text style={styles.modalLabel}>{t.validacaoMotivo}</Text>
            <TextInput
              style={{
                backgroundColor: '#F3F4F6',
                borderRadius: 8,
                padding: 12,
                fontSize: 14,
                color: '#1F2937',
                minHeight: 80,
                textAlignVertical: 'top',
                marginBottom: 20,
              }}
              placeholder={t.validacaoMotivoPlaceholder}
              placeholderTextColor="#9CA3AF"
              value={motivoSolicitacao}
              onChangeText={setMotivoSolicitacao}
              multiline
              numberOfLines={3}
            />
            </ScrollView>
            
            {/* Botões */}
            <View style={styles.modalButtons}>
              <TouchableOpacity 
                style={styles.modalButtonCancel}
                onPress={() => {
                  setModalValidacaoVisible(false);
                  setValidacaoInfo(null);
                  setMotivoSolicitacao('');
                }}
              >
                <Text style={styles.modalButtonCancelText}>{t.cancelar}</Text>
              </TouchableOpacity>
              
              <TouchableOpacity 
                style={[styles.modalButtonConfirm, styles.modalButtonAmber, enviandoSolicitacao && { opacity: 0.6 }]}
                onPress={handleEnviarSolicitacao}
                disabled={enviandoSolicitacao}
              >
                {enviandoSolicitacao ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={styles.modalButtonConfirmText}>{t.validacaoEnviar}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal de Confirmação de Substituição de Solicitação */}
      <Modal
        visible={modalSubstituirVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setModalSubstituirVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>⚠️ {language === 'pt-BR' ? 'Solicitação Pendente' : 'Solicitud Pendiente'}</Text>
            
            <Text style={[styles.modalDescricao, { marginBottom: 16, textAlign: 'center' }]}>
              {language === 'pt-BR' 
                ? `Já existe uma solicitação pendente para o dia ${substituirInfo?.dataAnterior}.`
                : `Ya existe una solicitud pendiente para el día ${substituirInfo?.dataAnterior}.`}
            </Text>
            
            <Text style={[styles.modalDescricao, { marginBottom: 20, textAlign: 'center', fontWeight: '600' }]}>
              {language === 'pt-BR' 
                ? `Deseja cancelar a anterior e criar uma nova para o dia ${substituirInfo?.dataNova}?`
                : `¿Desea cancelar la anterior y crear una nueva para el día ${substituirInfo?.dataNova}?`}
            </Text>
            
            {/* Botões */}
            <View style={styles.modalButtons}>
              <TouchableOpacity 
                style={styles.modalButtonCancel}
                onPress={() => {
                  setModalSubstituirVisible(false);
                  setSubstituirInfo(null);
                }}
              >
                <Text style={styles.modalButtonCancelText}>
                  {language === 'pt-BR' ? 'Não, manter' : 'No, mantener'}
                </Text>
              </TouchableOpacity>
              
              <TouchableOpacity 
                style={[styles.modalButtonConfirm, { backgroundColor: '#DC2626' }, processandoSubstituicao && { opacity: 0.6 }]}
                onPress={handleConfirmarSubstituicao}
                disabled={processandoSubstituicao}
              >
                {processandoSubstituicao ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={styles.modalButtonConfirmText}>
                    {language === 'pt-BR' ? 'Sim, substituir' : 'Sí, reemplazar'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const { width } = Dimensions.get('window');
// cellSize removido - usando porcentagem

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#EEF2FF' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#EEF2FF' },
  header: { backgroundColor: '#3B82F6', paddingTop: 50, paddingBottom: 20, paddingHorizontal: 20, borderBottomLeftRadius: 24, borderBottomRightRadius: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  headerTitle: { color: '#fff', fontSize: 18, fontWeight: '600' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statusDot: { width: 8, height: 8, borderRadius: 4, marginRight: 8 },
  langButton: { paddingHorizontal: 8, paddingVertical: 4 },
  langText: { color: '#fff', fontSize: 12 },
  iconButton: { padding: 6 },
  iconText: { fontSize: 16 },
  avatarButton: { marginLeft: 4 },
  avatarSmall: { width: 32, height: 32, borderRadius: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.6)' },
  avatarSmallPlaceholder: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.25)', justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: 'rgba(255,255,255,0.6)' },
  avatarSmallText: { fontSize: 16 },
  fecharCalendarioBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#DBEAFE', marginHorizontal: 20, marginTop: 12, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: '#93C5FD' },
  fecharCalendarioIcon: { fontSize: 18, color: '#2563EB', fontWeight: '700', marginRight: 10 },
  fecharCalendarioText: { fontSize: 14, color: '#2563EB', fontWeight: '600' },
  content: { flex: 1, paddingHorizontal: 20, paddingTop: 16 },
  
  // Banner Visualização
  bannerVisualizacao: { backgroundColor: '#FEF3C7', paddingVertical: 12, paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: '#FDE68A' },
  bannerConteudo: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  bannerIcone: { fontSize: 18, marginRight: 10 },
  bannerTextos: { flex: 1 },
  bannerTitulo: { fontSize: 14, fontWeight: '700', color: '#92400E' },
  bannerSubtexto: { fontSize: 12, color: '#A16207', marginTop: 2 },
  bannerBotoes: { flexDirection: 'row', gap: 8 },
  bannerBtnSair: { flex: 1, paddingVertical: 8, borderRadius: 6, borderWidth: 1, borderColor: '#F59E0B', alignItems: 'center' },
  bannerBtnSairText: { color: '#D97706', fontSize: 13, fontWeight: '600' },
  bannerBtnHoje: { flex: 1, backgroundColor: '#F59E0B', paddingVertical: 8, borderRadius: 6, alignItems: 'center' },
  bannerBtnHojeText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  
  // Card Visualização (sem liquidação)
  cardVisualizacao: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, borderLeftWidth: 4, borderLeftColor: '#F59E0B' },
  cardVisualizacaoHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  cardVisualizacaoIcone: { fontSize: 24, marginRight: 12 },
  cardVisualizacaoTitulo: { fontSize: 16, fontWeight: '700', color: '#1F2937' },
  cardVisualizacaoData: { fontSize: 13, color: '#6B7280', marginTop: 2 },
  cardVisualizacaoAviso: { fontSize: 13, color: '#6B7280', lineHeight: 20, backgroundColor: '#F9FAFB', padding: 12, borderRadius: 8 },
  
  // Loading Visualização
  loadingVisualizacao: { alignItems: 'center', paddingVertical: 40 },
  loadingVisualizacaoText: { fontSize: 13, color: '#6B7280', marginTop: 8 },
  
  // Totalizadores
  totalizadoresRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  totalizadorCard: { flex: 1, backgroundColor: '#fff', borderRadius: 12, padding: 16, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 2, elevation: 2 },
  totalizadorTotal: { borderTopWidth: 3, borderTopColor: '#3B82F6' },
  totalizadorAtivo: { borderTopWidth: 3, borderTopColor: '#10B981' },
  totalizadorInativo: { borderTopWidth: 3, borderTopColor: '#EF4444' },
  totalizadorValor: { fontSize: 28, fontWeight: '700', color: '#1F2937' },
  totalizadorLabel: { fontSize: 11, fontWeight: '500', color: '#6B7280', marginTop: 4, textTransform: 'uppercase' },
  
  // Ver Clientes
  verClientesBtn: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E5E7EB' },
  verClientesBtnIcon: { fontSize: 20, marginRight: 12 },
  verClientesBtnText: { flex: 1, fontSize: 15, fontWeight: '600', color: '#3B82F6' },
  verClientesBtnArrow: { fontSize: 24, color: '#9CA3AF' },
  
  // Sem Clientes
  semClientesCard: { backgroundColor: '#F9FAFB', borderRadius: 12, padding: 24, alignItems: 'center', marginBottom: 12 },
  semClientesIcone: { fontSize: 32, marginBottom: 8 },
  semClientesTexto: { fontSize: 14, color: '#6B7280', textAlign: 'center' },
  
  // Info Card (Calendário)
  infoCard: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, borderLeftWidth: 4, borderLeftColor: '#3B82F6' },
  infoTitulo: { fontSize: 16, fontWeight: '700', color: '#1F2937', marginBottom: 8 },
  infoTexto: { fontSize: 14, color: '#6B7280', lineHeight: 20 },
  
  // Calendário
  calendarioCard: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 12 },
  mesHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  mesNavBtn: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
  mesNavText: { fontSize: 28, color: '#6B7280', fontWeight: '300' },
  mesTitulo: { fontSize: 16, fontWeight: '600', color: '#1F2937' },
  diasSemanaRow: { flexDirection: 'row', marginBottom: 8 },
  diaSemanaCell: { alignItems: 'center', paddingVertical: 8 },
  diaSemanaText: { fontSize: 12, fontWeight: '600', color: '#9CA3AF' },
  diasGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  diaCell: { alignItems: 'center', justifyContent: 'flex-start', paddingTop: 4, paddingBottom: 6, minHeight: 52 },
  diaPulso: { position: 'absolute', top: 2, left: 2, right: 2, bottom: 2, borderRadius: 10 },
  avisoSolicBox: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#F3F4F6', gap: 8 },
  avisoSolicLinha: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  avisoSolicPonto: { width: 9, height: 9, borderRadius: 5 },
  avisoSolicTx: { flex: 1, fontSize: 12.5, fontWeight: '600', lineHeight: 18 },
  diaCellHoje: { backgroundColor: '#EFF6FF', borderRadius: 8 },
  diaNumero: { fontSize: 14, fontWeight: '500', color: '#1F2937' },
  diaNumeroOutroMes: { color: '#D1D5DB' },
  diaNumeroHoje: { color: '#3B82F6', fontWeight: '700' },
  diaIndicador: { width: 20, height: 20, borderRadius: 10, marginTop: 2, justifyContent: 'center', alignItems: 'center' },
  diaIcone: { fontSize: 10, color: '#9CA3AF' },
  diaAberto: { backgroundColor: '#D1FAE5', borderWidth: 2, borderColor: '#10B981' },
  diaFechado: { backgroundColor: '#DBEAFE', borderWidth: 2, borderColor: '#3B82F6' },
  diaAprovado: { backgroundColor: '#E9D5FF', borderWidth: 2, borderColor: '#8B5CF6' },
  diaReaberto: { backgroundColor: '#FEF3C7', borderWidth: 2, borderColor: '#F59E0B' },
  diaSemRegistro: { backgroundColor: '#F3F4F6', borderWidth: 1, borderColor: '#D1D5DB' },
  iconeAberto: { color: '#10B981' },
  iconeFechado: { color: '#3B82F6' },
  iconeReaberto: { color: '#F59E0B' },
  
  // Legenda
  legenda: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#E5E7EB' },
  legendaTitulo: { fontSize: 12, fontWeight: '600', color: '#6B7280', marginBottom: 12 },
  legendaItens: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  legendaItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendaCor: { width: 16, height: 16, borderRadius: 8 },
  legendaCorAberto: { backgroundColor: '#D1FAE5', borderWidth: 2, borderColor: '#10B981' },
  legendaCorFechado: { backgroundColor: '#DBEAFE', borderWidth: 2, borderColor: '#3B82F6' },
  legendaCorAprovado: { backgroundColor: '#E9D5FF', borderWidth: 2, borderColor: '#8B5CF6' },
  legendaCorReaberto: { backgroundColor: '#FEF3C7', borderWidth: 2, borderColor: '#F59E0B' },
  legendaCorSemRegistro: { backgroundColor: '#F3F4F6', borderWidth: 1, borderColor: '#D1D5DB' },
  legendaTexto: { fontSize: 12, color: '#6B7280' },
  
  // Aviso Reaberto
  avisoReaberto: { marginTop: 12, backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 8, padding: 10 },
  avisoReabertoText: { fontSize: 12, color: '#92400E', lineHeight: 18 },
  
  // Cards originais
  card: { backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 4, elevation: 3 },
  cardVendedor: { borderTopWidth: 4 },
  vendedorRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#3B82F6', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  avatarText: { fontSize: 20 },
  vendedorNome: { fontSize: 16, fontWeight: '600', color: '#1F2937', flex: 1 },
  statusRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, borderTopWidth: 1, borderTopColor: '#E5E7EB' },
  // Mesma regra da `clienteRow`: a data encolhe, o selo de status nao. Sem
  // isto o selo perde letra ("ABERT") quando a data ocupa a linha inteira.
  dataContainer: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  statusIcon: { fontSize: 14 },
  dataText: { fontSize: 12, color: '#6B7280', fontWeight: '500' },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, flexShrink: 0 },
  statusText: { fontSize: 11, fontWeight: '700' },
  notasLabel: { flexDirection: 'row', alignItems: 'center', marginTop: 12, paddingVertical: 10, paddingHorizontal: 12, backgroundColor: '#FFFBEB', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 8 },
  notasLabelIcon: { fontSize: 14, marginRight: 6 },
  notasLabelText: { fontSize: 13, fontWeight: '600', color: '#92400E', flex: 1 },
  notasBadge: { backgroundColor: '#F59E0B', borderRadius: 10, paddingHorizontal: 7, paddingVertical: 1, marginRight: 6 },
  notasBadgeText: { fontSize: 11, fontWeight: '700', color: '#FFF' },
  notasLabelArrow: { fontSize: 18, color: '#D97706', fontWeight: '300' },
  verDatasButton: { marginTop: 12, borderWidth: 1, borderColor: '#BFDBFE', borderRadius: 8, paddingVertical: 10, alignItems: 'center', backgroundColor: '#F0F9FF' },
  verDatasText: { color: '#3B82F6', fontSize: 13, fontWeight: '500' },
  metaRow: { flexDirection: 'row', marginBottom: 12 },
  metaItem: { flex: 1, alignItems: 'center' },
  metaExtra: { fontSize: 11, color: '#6B7280', marginTop: 6, textAlign: 'center' },
  metaLabel: { fontSize: 10, color: '#6B7280', fontWeight: '600', textTransform: 'uppercase', marginBottom: 4 },
  metaValue: { fontSize: 14, fontWeight: '700', color: '#1F2937' },
  metaProgresso: { color: '#3B82F6' },
  progressBar: { height: 8, backgroundColor: '#E5E7EB', borderRadius: 4, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: '#3B82F6', borderRadius: 4 },
  sectionTitle: { fontSize: 14, fontWeight: '600', color: '#1F2937', marginBottom: 12 },
  sectionTitleOutside: { fontSize: 14, fontWeight: '600', color: '#1F2937', marginBottom: 12, marginLeft: 4 },
  // `gap` + rotulo com `flex: 1` + valor com `flexShrink: 0`: o rotulo
  // QUEBRA LINHA quando falta largura, em vez de ser cortado. O padrao do
  // React Native e `flexShrink: 0`, o inverso da web -- sem isto
  // "Clientes Renegociados:" sai pela borda do cartao e o Android corta.
  clienteRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, paddingVertical: 8 },
  clienteRowTotal: { borderTopWidth: 1, borderTopColor: '#E5E7EB', marginTop: 8, paddingTop: 12 },
  clienteLabel: { fontSize: 14, color: '#6B7280', flex: 1 },
  clienteValue: { fontSize: 14, fontWeight: '600', color: '#1F2937', flexShrink: 0, textAlign: 'right' },
  clienteLabelTotal: { fontSize: 14, fontWeight: '600', color: '#1F2937', flex: 1 },
  clienteValueTotal: { fontSize: 16, fontWeight: '700', color: '#1F2937', flexShrink: 0, textAlign: 'right' },
  cardCaixa: { borderLeftWidth: 4, borderLeftColor: '#10B981' },
  cardPagamentos: { borderLeftWidth: 4, borderLeftColor: '#EF4444' },
  financeiroContent: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  // ⚠ ESTE `flex: 1` E O CONSERTO DOS VALORES CORTADOS.
  //
  // A coluna de texto era um `<View>` pelado ao lado de um indicador de 40px
  // fixos. Sem `flex`, no React Native ela nasce com `flexShrink: 0` -- o
  // INVERSO da web --, entao `$ 125.400,00` em fontSize 24 nao tinha como
  // encolher nem quebrar: passava da borda e o Android cortava. Caixa e
  // Pagamentos sao os dois maiores numeros da tela, e eram exatamente os
  // dois sem esta protecao.
  //
  // E a mesma correcao de `clienteRow`, cujo comentario acima ja descrevia
  // o padrao -- aplicada ali e esquecida aqui.
  financeiroTexto: { flex: 1 },
  financeiroLabel: { fontSize: 14, color: '#6B7280', marginBottom: 4 },
  financeiroValor: { fontSize: 24, fontWeight: '700', color: '#1F2937' },
  financeiroDetalhe: { fontSize: 12, color: '#9CA3AF', marginTop: 8 },
  indicadorVerde: { width: 40, height: 40, backgroundColor: '#D1FAE5', borderRadius: 8 },
  indicadorAmbar: { width: 40, height: 40, backgroundColor: '#FEF3C7', borderRadius: 8 },
  cardMicroseguro: { borderLeftWidth: 4, borderLeftColor: '#D97706' },
  indicadorVermelho: { width: 40, height: 40, backgroundColor: '#FEE2E2', borderRadius: 8 },
  operacoesRow: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  operacaoCard: { flex: 1, borderRadius: 8, padding: 8, borderLeftWidth: 2 },
  operacaoVendas: { backgroundColor: '#ECFDF5', borderLeftColor: '#10B981' },
  operacaoReceitas: { backgroundColor: '#EFF6FF', borderLeftColor: '#3B82F6' },
  operacaoDespesas: { backgroundColor: '#FEF2F2', borderLeftColor: '#EF4444' },
  opLabelVerde: { fontSize: 10, fontWeight: '500', color: '#059669' },
  opValorVerde: { fontSize: 14, fontWeight: '700', color: '#065F46' },
  opDetalheVerde: { fontSize: 10, color: '#047857' },
  opLabelAzul: { fontSize: 10, fontWeight: '500', color: '#2563EB' },
  opValorAzul: { fontSize: 14, fontWeight: '700', color: '#1E40AF' },
  opDetalheAzul: { fontSize: 10, color: '#1D4ED8' },
  opLabelVermelho: { fontSize: 10, fontWeight: '500', color: '#DC2626' },
  opValorVermelho: { fontSize: 14, fontWeight: '700', color: '#991B1B' },
  opDetalheVermelho: { fontSize: 10, color: '#B91C1C' },
  microSeguroCard: { backgroundColor: '#FEF9C3', borderRadius: 12, padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#FDE047' },
  microSeguroHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  microSeguroIcon: { fontSize: 16, marginRight: 8 },
  microSeguroTitle: { flex: 1, fontSize: 12, fontWeight: '600', color: '#A16207' },
  microSeguroArrow: { fontSize: 20, color: '#CA8A04' },
  microSeguroContent: { flexDirection: 'row' },
  microSeguroItem: { flex: 1 },
  microSeguroLabel: { fontSize: 12, color: '#6B7280', marginBottom: 2 },
  microSeguroValue: { fontSize: 18, fontWeight: '700', color: '#1F2937' },
  encerrarButton: { backgroundColor: '#D97706', borderRadius: 12, paddingVertical: 18, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginBottom: 12 },
  encerrarButtonDisabled: { backgroundColor: '#9CA3AF' },
  encerrarIcon: { fontSize: 18 },
  encerrarText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  semLiquidacao: { alignItems: 'center', paddingVertical: 80 },
  semLiquidacaoIcon: { fontSize: 64, marginBottom: 16 },
  semLiquidacaoText: { fontSize: 16, color: '#6B7280', marginBottom: 24 },
  iniciarButton: { backgroundColor: '#10B981', paddingHorizontal: 32, paddingVertical: 16, borderRadius: 12 },
  iniciarText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  modalContent: { backgroundColor: '#fff', borderRadius: 16, padding: 24, width: '100%', maxWidth: 400 },
  // Para modal cujo conteúdo não tem tamanho previsível. `modalOverlay` tem
  // `justifyContent: 'center'`, então conteúdo maior que a tela transborda
  // pelas DUAS pontas e não há como alcançar o que ficou fora -- não existe
  // rolagem no overlay. O teto segura o cartão e o `flexShrink` deixa o
  // ScrollView encolher dentro dele (sem o flexShrink ele toma o tamanho do
  // conteúdo e o teto não tem o que cortar).
  modalContentRolavel: { maxHeight: '85%' },
  modalCorpoRolavel: { flexShrink: 1 },
  modalTitle: { fontSize: 20, fontWeight: '700', color: '#1F2937', marginBottom: 16, textAlign: 'center' },
  modalDescricao: { fontSize: 14, color: '#6B7280', textAlign: 'center', marginBottom: 16 },
  modalAtencao: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#FDE68A', borderRadius: 8, padding: 12, marginBottom: 20 },
  modalAtencaoText: { fontSize: 13, color: '#92400E' },
  modalLabel: { fontSize: 14, color: '#6B7280', marginBottom: 8 },
  modalInputContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F4F6', borderRadius: 8, marginBottom: 24 },
  modalInputPrefix: { paddingLeft: 16, fontSize: 18, color: '#6B7280' },
  modalInput: { flex: 1, padding: 16, fontSize: 18, color: '#1F2937' },
  modalButtons: { flexDirection: 'row', gap: 12 },
  modalButtonCancel: { flex: 1, paddingVertical: 14, borderRadius: 8, borderWidth: 1, borderColor: '#E5E7EB', alignItems: 'center' },
  modalButtonCancelText: { color: '#6B7280', fontWeight: '500' },
  modalButtonConfirm: { flex: 1, paddingVertical: 14, borderRadius: 8, backgroundColor: '#10B981', alignItems: 'center' },
  modalButtonAmber: { backgroundColor: '#D97706' },
  modalButtonRed: { backgroundColor: '#DC2626' },
  pendenciaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  pendenciaTipo: { fontSize: 13, fontWeight: '600', color: '#1F2937' },
  pendenciaCliente: { fontSize: 12, color: '#4B5563' },
  pendenciaData: { fontSize: 11, color: '#9CA3AF' },
  pendenciaBadge: { fontSize: 10, fontWeight: '600', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, flexShrink: 0 },
  pendenciaBadgePend: { color: '#B45309', backgroundColor: '#FEF3C7' },
  pendenciaBadgeAprov: { color: '#047857', backgroundColor: '#D1FAE5' },
  modalButtonConfirmText: { color: '#fff', fontWeight: '600' },
  // Caixa Inicial Automático (somente leitura)
  caixaInicialInfo: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: '#EFF6FF', padding: 12, borderRadius: 8, marginBottom: 16, borderWidth: 1, borderColor: '#BFDBFE' },
  caixaInicialInfoIcon: { fontSize: 14, marginRight: 8 },
  caixaInicialInfoText: { flex: 1, fontSize: 13, color: '#1E40AF', lineHeight: 18 },
  caixaInicialReadOnly: { backgroundColor: '#F0FDF4', borderWidth: 2, borderColor: '#86EFAC', borderRadius: 12, padding: 20, marginBottom: 24, alignItems: 'center' },
  caixaInicialLabel: { fontSize: 13, color: '#166534', marginBottom: 8 },
  caixaInicialValor: { fontSize: 28, fontWeight: '700', color: '#10B981' },
});