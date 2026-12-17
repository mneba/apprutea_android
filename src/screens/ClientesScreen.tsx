import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Dimensions, FlatList, LayoutAnimation, Platform, RefreshControl, StyleSheet, TouchableOpacity, UIManager, View } from 'react-native';
import { Text, TextInput } from '../components/texto';
import AlphabetSidebar from '../components/AlphabetSidebar';
import Carregando from '../components/Carregando';
import AutorizacaoEstornoModal from '../components/AutorizacaoEstornoModal';
import ClienteCardLiquidacao from '../components/ClienteCardLiquidacao';
import ClienteCardTodos from '../components/ClienteCardTodos';
import ClienteDetalhesModal from '../components/ClienteDetalhesModal';
import EstornoModal, { RecebimentoEstorno } from '../components/EstornoModal';
import FiltrosDrawer from '../components/FiltrosDrawer';
import LegendaCoresModal from '../components/LegendaCoresModal';
import { ModalCriarNota, ModalNotasLista, buscarNotasCountPorClientes } from '../components/NotasComponent';
import PagamentoModal from '../components/PagamentoModal';
import { useTrabalhaCredito } from '../hooks/useTrabalhaCredito';
import MenuPagamento from '../components/MenuPagamento';
import ReciboPagamento, { type DadosPagamentoRecibo } from '../components/ReciboPagamento';
import { registrarAcao } from '../services/auditoriaApp';
import ConfirmModal, { LinhaConfirm } from '../components/ConfirmModal';
import PagarMultiplasModal from '../components/PagarMultiplasModal';
import ValorLivreModal from '../components/ValorLivreModal';
import ParcelasModal, { PagamentoDetalhe, EmprestimoResumo } from '../components/ParcelasModal';
import ProximosDiasModal from '../components/ProximosDiasModal';
import ReordenarModal from '../components/ReordenarModal';
import { useAuth } from '../contexts/AuthContext';
import { Language, useLiquidacaoContext } from '../contexts/LiquidacaoContext';
import useClientesLiquidacao from '../hooks/useClientesLiquidacao';
import useClientesTodos from '../hooks/useClientesTodos';
import useGPSTracking from '../hooks/useGPSTracking';
import { DIAS_SEMANA_CURTO } from '../constants/novaVendaConstants';
import { buscarDiasSemana, MapaDiasSemana } from '../services/diasSemanaEmprestimos';
import { supabase } from '../services/supabase';
import { mensagemErro } from '../utils/mensagemErro';
import { moeda, data, diaMes, hora, numeroBr, chaveData } from '../utils/formato';
import { normalizarBusca } from '../utils';
const { width: SCREEN_WIDTH } = Dimensions.get('window');
const DRAWER_WIDTH = SCREEN_WIDTH * 0.75;

// Language importado do LiquidacaoContext
// Expansão do card: animação nativa de altura.
//
// Sem isto o conteúdo aparece de uma vez, e num aparelho lento a troca brusca
// é lida como travada. 180ms é curto o bastante para não atrasar o vendedor e
// longo o bastante para o olho acompanhar.
const ANIM_EXPANDIR = {
  duration: 180,
  update: { type: LayoutAnimation.Types.easeInEaseOut, property: LayoutAnimation.Properties.opacity },
};

// No Android com a arquitetura antiga o LayoutAnimation vem desligado. Na
// nova o método nem existe — daí o teste antes de chamar.
if (Platform.OS === 'android' && (UIManager as any).setLayoutAnimationEnabledExperimental) {
  (UIManager as any).setLayoutAnimationEnabledExperimental(true);
}

// Preferência de densidade da lista, por aparelho.
//
// Compacto deixa o card colapsado só com nome e telefone; tudo mais abre no
// toque, já com os botões. Há quem prefira ver os valores sem tocar, então é
// escolha do usuário — e ela persiste até ele desligar.
const CHAVE_COMPACTO = 'clientes_modo_compacto';

type TabAtiva = 'liquidacao' | 'todos';
type FiltroLiquidacao = 'todos' | 'atrasados' | 'pagas';
type OrdenacaoLiquidacao = 'rota' | 'nome';

interface ClienteRotaDia {
  cliente_id: string; codigo_cliente: number | null; nome: string;
  telefone_celular: string | null; endereco: string | null;
  foto_url: string | null;
  latitude: number | null; longitude: number | null;
  emprestimo_id: string; saldo_emprestimo: number; valor_principal: number; valor_total?: number;
  numero_parcelas: number; status_emprestimo: string; rota_id: string;
  frequencia_pagamento: string; parcela_id: string; numero_parcela: number;
  valor_parcela: number; valor_pago_parcela: number; saldo_parcela: number;
  status_parcela: string; data_vencimento: string; ordem_visita_dia: number | null;
  liquidacao_id: string | null; tem_parcelas_vencidas: boolean;
  total_parcelas_vencidas: number; valor_total_vencido: number;
  status_dia: 'PAGO' | 'PARCIAL' | 'EM_ATRASO' | 'PENDENTE';
  permite_emprestimo_adicional: boolean; is_parcela_atrasada?: boolean;
  data_emprestimo?: string; cliente_created_at?: string;
}

interface EmprestimoData {
  emprestimo_id: string; saldo_emprestimo: number; valor_principal: number; valor_total?: number;
  numero_parcelas: number; status_emprestimo: string; frequencia_pagamento: string;
  /** Quitado que já gerou renovação (não cancelada). Vem do repo; o card desabilita Renovar. */
  ja_renovado?: boolean;
  parcela_id: string; numero_parcela: number; valor_parcela: number;
  valor_pago_parcela: number; saldo_parcela: number; status_parcela: string;
  data_vencimento: string; ordem_visita_dia: number | null;
  tem_parcelas_vencidas: boolean; total_parcelas_vencidas: number;
  valor_total_vencido: number; status_dia: 'PAGO' | 'PARCIAL' | 'EM_ATRASO' | 'PENDENTE';
  is_parcela_atrasada?: boolean;
  pagamento_info?: { valorPago: number; creditoGerado: number; valorParcela: number; dataPagamento?: string | null };
  data_emprestimo?: string;
  /** Dia operacional a que a linha pertence, vindo do payload do dia. Era
   *  copiado via `(r as any).dia_referencia` sem existir no tipo. */
  dia_referencia?: string | null;
}

interface ClienteAgrupado {
  cliente_id: string; codigo_cliente: number | null; nome: string;
  telefone_celular: string | null; endereco: string | null;
  foto_url: string | null;
  latitude: number | null; longitude: number | null; rota_id: string;
  emprestimos: EmprestimoData[]; qtd_emprestimos: number; tem_multiplos_vencimentos: boolean;
}

// Um item da lista da liquidação = UM card.
// Normalmente é o cliente com todos os seus empréstimos (o card vira carrossel
// quando são 2+). Na aba "Pagas" o cliente com 2+ contas é QUEBRADO em um card
// por empréstimo pago: como a ordenação ali é o momento do pagamento, quem
// pagou uma conta às 10h e a outra às 13h aparece duas vezes, cada uma na sua
// posição real — com outros clientes entre elas.
interface ItemLista {
  key: string;
  nome: string;               // exigido pelo AlphabetSidebar
  cliente: ClienteAgrupado;
  emprestimos: EmprestimoData[];
  ms: number;                 // 1º pagamento do item nesta liquidação (ordenação)
}

interface ClienteTodos {
  id: string; codigo_cliente: number | null; nome: string;
  telefone_celular: string | null; foto_url: string | null;
  status: string; tem_atraso: boolean;
  permite_renegociacao: boolean; permite_emprestimo_adicional: boolean;
  cliente_created_at?: string;
  emprestimos: EmprestimoTodos[];
}

interface EmprestimoTodos {
  id: string; valor_principal: number; saldo_emprestimo: number;
  valor_parcela: number; numero_parcelas: number; numero_parcela_atual: number;
  status: string; frequencia_pagamento: string; tipo_emprestimo: string;
  total_parcelas_vencidas: number; valor_total_vencido: number;
  data_vencimento_mais_antiga?: string | null;
  data_emprestimo?: string;
}

interface PagamentoParcela {
  parcela_id: string; cliente_id: string; valor_pago_atual: number;
  valor_credito_gerado: number; valor_credito_usado?: number; valor_pago_nesta_liq?: number; valor_credito_usado_nesta_liq?: number; valor_parcela: number; data_pagamento: string;
  created_at?: string; liquidacao_id?: string;
}

interface ParcelaModal {
  parcela_id: string;
  numero_parcela: number;
  data_vencimento: string;
  valor_parcela: number;
  status: string;
  data_pagamento: string | null;
  valor_multa: number;
  valor_pago?: number;
  valor_saldo?: number;
  credito_gerado?: number;
  saldo_excedente?: number;
  liquidacao_id?: string | null;
  data_liquidacao?: string | null;
  observacoes?: string | null;
}

const textos = {
  'pt-BR': {
    titulo: 'Meus Clientes', hoje: 'Hoje', clientes: 'clientes',
    liquidacao: 'Liquidação', todosList: 'Todos', buscar: 'Buscar...',
    ordemRota: 'Ordem rota', ordemNome: 'Nome A-Z',
    filtroTodos: 'Todos', filtroAtrasados: 'Atrasados', filtroPagas: 'Pagas',
    ocultarLiquidacao: 'Ocultar clientes da liquidação',
    freqTodos: 'Todas', freqDiario: 'Diário', freqSemanal: 'Semanal',
    freqQuinzenal: 'Quinzenal', freqMensal: 'Mensal', freqFlexivel: 'Flexível',
    parcela: 'Parcela', saldoEmprestimo: 'Saldo Empréstimo',
    parcelasVencidas: 'parcela(s) vencida(s)', totalAtraso: 'Total em atraso:',
    emprestimo: 'Empréstimo', principal: 'Principal', juros: 'Juros',
    total: 'Total', jaPago: 'Já Pago', saldo: 'Saldo', parcelas: 'Parcelas',
    progresso: 'Progresso', restantes: 'restante(s)',
    pagar: 'Pagar', verParcelas: 'Parcelas', contato: 'Contato', ir: 'IR', notas: 'Notas',
    semParcelaEmAberto: 'Sem parcela em aberto',
    semClientes: 'Nenhum cliente encontrado', carregando: 'Carregando clientes...',
    statusAtraso: 'Atraso', statusInativo: 'Inativo',
    tipoFiltro: 'Tipo:...', statusFiltro: 'Situação na carteira:...',
    tipoTodos: 'Todos', tipoNovo: 'Novo', tipoRenovacao: 'Renovação', tipoRenegociacao: 'Renegociação',
    stTodos: 'Todos', stAberto: 'Em aberto', stAtraso: 'Em atraso', stQuitado: 'Quitado', stRenegociado: 'Já renegociou',
    pago: 'Pago:', original: 'Original:', credito: 'Crédito:',
    empAtivo: 'Empréstimo Ativo', empVencido: 'Empréstimo Vencido',
    empRenegociado: 'Renegociado', empQuitado: 'Quitado',
    valorParcela: 'Valor Parcela', saldoDevedor: 'Saldo Devedor', saldoRenegociado: 'Saldo Renegociado',
    empAdicional: 'Empréstimo Adicional', detalhes: 'Detalhes',
    novoEmprestimo: 'Novo Empréstimo',
    confirmarNovoEmprestimo: 'Deseja criar um novo empréstimo para este cliente? Os dados cadastrais serão pré-preenchidos.',
    sim: 'Sim', nao: 'Não',
    renegociar: 'Renegociar',
    renegociacaoNaoPermitida: 'Renegociação não autorizada para este cliente. Solicite autorização ao administrador.',
    modoVisualizacao: 'Modo Visualização',
    modoVisualizacaoDesc: 'Visualizando dados de',
    modoVisualizacaoSair: 'Sair',
    estornar: 'Estornar', venc: 'Venc:', em: 'Pago em:', liq: 'Liquidação:', fechar: 'Fechar',
    quitarTudo: 'QUITAR TUDO', confirmar: 'Confirmar', cancelar: 'Cancelar',
    atencaoQuitacao: 'Quitação de Empréstimo',
    confirmarQuitar: 'Sim, Quitar',
    creditoDisponivel: 'Crédito disponível:',
    registrarPagamento: 'Registrar Pagamento', valorAPagar: 'Valor a pagar',
    maxPermitido: 'Máx:',
    forma: 'Forma:', gpsOk: 'GPS OK', gpsErro: 'Sem GPS',
    pagarBtn: 'PAGAR', pendente: 'PENDENTE', vencimento: 'Vencimento:',
    processando: 'Processando...', sucesso: 'Pagamento registrado!',
    aguardeNaoFeche: 'Aguarde, nao feche o aplicativo',
    registrando: 'Registrando...', emprestimoLbl: 'Empréstimo', jaPagoLbl: 'Já pago',
    estePagamento: 'Este pagamento', novoSaldoLbl: 'Novo saldo',
    erro: 'Erro ao registrar pagamento',
    motivoEstorno: 'Motivo do estorno', estornarPagamento: 'Estornar Pagamento',
    confirmarEstorno: 'CONFIRMAR ESTORNO',
    estornoSucesso: 'Estorno realizado!', estornoErro: 'Erro ao estornar',
    liquidacaoNecessaria: 'É necessário ter uma liquidação aberta para esta operação.',
    // As tres palavras da decomposicao da quitacao. Usadas pelo menu de
    // pagamento E pela tela de confirmacao -- uma fonte so.
    parcelasAbertoLbl: 'Parcelas em aberto',
    creditoClienteLbl: 'Crédito do cliente',
    aReceberLbl: 'A receber em dinheiro',
    usar: 'Usar',
    saldoAnterior: 'Saldo anterior de',
    valorPendente: 'Valor pendente:',
    pagamentoBloqueado: 'Pagamento bloqueado',
    irProximaParcela: 'Ir para próxima parcela pendente',
    carregandoDados: 'Carregando dados...',
    liquidacaoFechada: 'Liquidação fechada',
    semLiquidacaoAberta: 'Nenhuma liquidação aberta',
    abrirLiquidacao: 'Abra uma liquidação para operar',
    // Strings adicionais para Alerts e popups
    atencao: 'Atenção', erroGenerico: 'Erro', sucessoGenerico: 'Sucesso', aviso: 'Aviso',
    // 16/11/2026: estas seis eram lidas via `t.x || 'texto'` sem existir em
    // nenhum idioma -- o espanhol mostrava o fallback em portugues.
    semCredito: 'Não há crédito disponível', usarCredito: 'Usar crédito',
    seraAplicadoCascata: 'será aplicado nas próximas parcelas (quita as que cobrir).',
    semSaldoQuitar: 'Empréstimo já está quitado', quitarEmprestimo: 'Quitar empréstimo',
    pagoLbl: 'pago',
    erroCarregarParcelas: 'Não foi possível carregar as parcelas.',
    dadosClienteIndisponiveis: 'Dados do cliente não disponíveis',
    nenhumaParcela: 'Nenhuma parcela pendente encontrada',
    erroBuscarParcela: 'Não foi possível buscar a próxima parcela',
    pagamentoNaoPermitido: 'Pagamento não permitido',
    valorInvalido: 'Valor inválido',
    informeValor: 'Informe um valor para pagar ou use o crédito disponível',
    nenhumaParcelaEncontrada: 'Nenhuma parcela encontrada',
    transferencia: 'Transf/PIX',
    pagoStatus: 'PAGO', parcialStatus: 'PARCIAL', vencidaStatus: 'VENCIDA',
    creditoGerado: 'Crédito gerado:',
    semNumero: 'Sem número',
    existemParcelas: 'Existem',
    parcelasAnteriores: 'parcela(s) anterior(es) pendente(s) com saldo de',
    quitarPrimeiro: 'É necessário quitar as parcelas mais antigas primeiro.',
    saldoAnteriorParcelas: 'parcela(s)',
    incluirAtraso: 'Incluir atraso',
    quitacaoAntecipada: 'Quitação antecipada',
    quitadoPorCredito: 'Quitado por crédito',
    restante: 'Restante:',
    pagoComAtraso: 'Pago com atraso',
    diasAtraso: 'dias de atraso',
    diaAtraso: 'dia de atraso',
    pagoNoDia: 'No dia',
    pagoAdiantado: 'Adiantado',
    dinheiro: 'Dinheiro',
    creditoUsado: 'Crédito usado',
    toqueDetalhes: 'Toque para ver detalhes',
    // O modal do "?" passou a explicar a TELA, nao so as cores: o relato do
    // Julio em 26/10 e 03/11/2026 foi somar os tres botoes e nao fechar. Os
    // numeros estavam certos; faltava dizer o que cada um conta.
    legendaTitulo: 'Como ler esta tela',
    secBotoes: 'Os três botões',
    secCores: 'Cores da borda do card',
    botLiqLabel: 'Liquidação',
    botLiqDesc: 'Clientes do dia que ainda não pagaram.',
    botPagosLabel: 'Pagos',
    botPagosDesc: 'Quem já pagou neste dia. Cliente com duas contas aparece uma vez por conta paga.',
    botTodosLabel: 'Todos',
    botTodosDesc: 'A carteira inteira da rota.',
    botSoma: 'Liquidação + Pagos = os clientes do dia. Quem está em dia não entra em nenhum dos dois: a parcela dele vence depois do dia da liquidação, e ele aparece só em Todos.',
    // "tempo sem pagar" era FALSO, e o campo pegou: a conta mede o atraso da
    // parcela em aberto mais ANTIGA, nao o tempo desde o ultimo pagamento.
    // Medido em 27/10/2026: 13 clientes passam de 15 dias por essa conta
    // tendo pagado nos ultimos 2 dias. A legenda prometia uma coisa e a cor
    // mostrava outra. A conta esta certa -- quem paga 1 de 20 parcelas
    // diarias nao esta em dia --, o texto e que mentia.
    legendaSubtitulo: 'Borda esquerda de cada card. A cor pega o pior entre cobranças perdidas e dias de atraso da parcela mais antiga em aberto.',
    legendaEntendido: 'Entendido',
    // Relato do Juan em 24/10/2026: cliente com 2 ou 3 dias de atraso em
    // verde. Nao era a cor -- era o dia. A liquidacao e a regua do tempo
    // (CLAUDE.md), e com o dia 26 aberto o cliente que vence em 26 esta EM
    // DIA, embora hoje seja 27. Medido em 27/10: 106 clientes em 16 rotas
    // nessa situacao, so porque a rota ainda nao chegou no dia de hoje.
    // A tela nunca dizia contra qual dia media. Agora diz.
    legendaDataRef: 'Contado até o dia da liquidação aberta ({data}), não até hoje.',
    legPagoLabel: 'Pago / Em dia', legPagoDesc: 'Nada vencido até o dia da liquidação',
    legPendenteLabel: 'Pendente', legPendenteDesc: 'Ainda não é dia de cobrança',
    legLeveLabel: 'Atraso leve', legLeveDesc: 'Até 3 cobranças perdidas e até 15 dias de atraso',
    legModeradoLabel: 'Atraso moderado', legModeradoDesc: '4 a 7 cobranças perdidas, ou mais de 15 dias de atraso',
    legCriticoLabel: 'Atraso crítico', legCriticoDesc: '8 ou mais cobranças perdidas, ou mais de 30 dias de atraso',
  },  'es': {
    titulo: 'Mis Clientes', hoje: 'Hoy', clientes: 'clientes',
    liquidacao: 'Liquidación', todosList: 'Todos', buscar: 'Buscar...',
    ordemRota: 'Orden ruta', ordemNome: 'Nombre A-Z',
    filtroTodos: 'Todos', filtroAtrasados: 'Atrasados', filtroPagas: 'Pagados',
    ocultarLiquidacao: 'Ocultar clientes de la liquidación',
    freqTodos: 'Todas', freqDiario: 'Diario', freqSemanal: 'Semanal',
    freqQuinzenal: 'Quincenal', freqMensal: 'Mensual', freqFlexivel: 'Flexible',
    parcela: 'Cuota', saldoEmprestimo: 'Saldo Préstamo',
    parcelasVencidas: 'cuota(s) vencida(s)', totalAtraso: 'Total en atraso:',
    emprestimo: 'Préstamo', principal: 'Principal', juros: 'Intereses',
    total: 'Total', jaPago: 'Ya Pagó', saldo: 'Saldo', parcelas: 'Cuotas',
    progresso: 'Progreso', restantes: 'restante(s)',
    pagar: 'Pagar', verParcelas: 'Cuotas', contato: 'Contacto', ir: 'IR', notas: 'Notas',
    semParcelaEmAberto: 'Sin cuota abierta',
    semClientes: 'Ningún cliente encontrado', carregando: 'Cargando clientes...',
    statusAtraso: 'Atraso', statusInativo: 'Inactivo',
    tipoFiltro: 'Tipo:...', statusFiltro: 'Situación en cartera:...',
    tipoTodos: 'Todos', tipoNovo: 'Nuevo', tipoRenovacao: 'Renovación', tipoRenegociacao: 'Renegociación',
    stTodos: 'Todos', stAberto: 'Abierto', stAtraso: 'En atraso', stQuitado: 'Liquidado', stRenegociado: 'Ya renegoció',
    pago: 'Pagado:', original: 'Original:', credito: 'Crédito:',
    empAtivo: 'Préstamo Activo', empVencido: 'Préstamo Vencido',
    empRenegociado: 'Renegociado', empQuitado: 'Liquidado',
    valorParcela: 'Valor Cuota', saldoDevedor: 'Saldo Deudor', saldoRenegociado: 'Saldo Renegociado',
    empAdicional: 'Préstamo Adicional', detalhes: 'Detalles',
    novoEmprestimo: 'Nuevo Préstamo',
    confirmarNovoEmprestimo: '¿Desea crear un nuevo préstamo para este cliente? Los datos de registro se completarán automáticamente.',
    sim: 'Sí', nao: 'No',
    renegociar: 'Renegociar',
    renegociacaoNaoPermitida: 'Renegociación no autorizada para este cliente. Solicite autorización al administrador.',
    modoVisualizacao: 'Modo Visualización',
    modoVisualizacaoDesc: 'Visualizando datos de',
    modoVisualizacaoSair: 'Salir',
    estornar: 'Reversar', venc: 'Venc:', em: 'Pagado:', liq: 'Liquidación:', fechar: 'Cerrar',
    quitarTudo: 'LIQUIDAR TODO', confirmar: 'Confirmar', cancelar: 'Cancelar',
    atencaoQuitacao: 'Liquidación de Préstamo',
    confirmarQuitar: 'Sí, Liquidar',
    creditoDisponivel: 'Crédito disponible:',
    registrarPagamento: 'Registrar Pago', valorAPagar: 'Valor a pagar',
    maxPermitido: 'Máx:',
    forma: 'Forma:', gpsOk: 'GPS OK', gpsErro: 'Sin GPS',
    pagarBtn: 'PAGAR', pendente: 'PENDIENTE', vencimento: 'Vencimiento:',
    processando: 'Procesando...', sucesso: '¡Pago registrado!',
    aguardeNaoFeche: 'Espere, no cierre la aplicacion',
    registrando: 'Registrando...', emprestimoLbl: 'Préstamo', jaPagoLbl: 'Ya pagado',
    estePagamento: 'Este pago', novoSaldoLbl: 'Nuevo saldo',
    erro: 'Error al registrar pago',
    motivoEstorno: 'Motivo de reversión', estornarPagamento: 'Reversar Pago',
    confirmarEstorno: 'CONFIRMAR REVERSIÓN',
    estornoSucesso: '¡Reversión realizada!', estornoErro: 'Error al reversar',
    liquidacaoNecessaria: 'Es necesario tener una liquidación abierta para esta operación.',
    parcelasAbertoLbl: 'Cuotas en abierto',
    creditoClienteLbl: 'Crédito del cliente',
    aReceberLbl: 'A recibir en efectivo',
    usar: 'Usar',
    saldoAnterior: 'Saldo anterior de',
    valorPendente: 'Valor pendiente:',
    pagamentoBloqueado: 'Pago bloqueado',
    irProximaParcela: 'Ir a próxima cuota pendiente',
    carregandoDados: 'Cargando datos...',
    liquidacaoFechada: 'Liquidación cerrada',
    semLiquidacaoAberta: 'Ninguna liquidación abierta',
    abrirLiquidacao: 'Abra una liquidación para operar',
    // Strings adicionais para Alerts e popups
    atencao: 'Atención', erroGenerico: 'Error', sucessoGenerico: 'Éxito', aviso: 'Aviso',
    semCredito: 'No hay crédito disponible', usarCredito: 'Usar crédito',
    seraAplicadoCascata: 'se aplicará a las próximas cuotas (liquida las que alcance).',
    semSaldoQuitar: 'El préstamo ya está liquidado', quitarEmprestimo: 'Liquidar préstamo',
    pagoLbl: 'pagado',
    erroCarregarParcelas: 'No fue posible cargar las cuotas.',
    dadosClienteIndisponiveis: 'Datos del cliente no disponibles',
    nenhumaParcela: 'Ninguna cuota pendiente encontrada',
    erroBuscarParcela: 'No fue posible buscar la próxima cuota',
    pagamentoNaoPermitido: 'Pago no permitido',
    valorInvalido: 'Valor inválido',
    informeValor: 'Informe un valor para pagar o use el crédito disponible',
    nenhumaParcelaEncontrada: 'Ninguna cuota encontrada',
    dinheiro: 'Efectivo', transferencia: 'Transf/PIX',
    pagoStatus: 'PAGADO', parcialStatus: 'PARCIAL', vencidaStatus: 'VENCIDA',
    creditoUsado: 'Crédito usado:', creditoGerado: 'Crédito generado:',
    semNumero: 'Sin número',
    existemParcelas: 'Existen',
    parcelasAnteriores: 'cuota(s) anterior(es) pendiente(s) con saldo de',
    quitarPrimeiro: 'Es necesario pagar las cuotas más antiguas primero.',
    saldoAnteriorParcelas: 'cuota(s)',
    incluirAtraso: 'Incluir atraso',
    quitacaoAntecipada: 'Liquidación anticipada',
    quitadoPorCredito: 'Liquidado por crédito',
    restante: 'Restante:',
    pagoComAtraso: 'Pagado con atraso',
    diasAtraso: 'días de atraso',
    diaAtraso: 'día de atraso',
    pagoNoDia: 'A tiempo',
    pagoAdiantado: 'Adelantado',
    toqueDetalhes: 'Toque para ver detalles',
    legendaTitulo: 'Cómo leer esta pantalla',
    secBotoes: 'Los tres botones',
    secCores: 'Colores del borde de la tarjeta',
    botLiqLabel: 'Liquidación',
    botLiqDesc: 'Clientes del día que aún no han pagado.',
    botPagosLabel: 'Pagados',
    botPagosDesc: 'Quien ya pagó en este día. El cliente con dos cuentas aparece una vez por cuenta pagada.',
    botTodosLabel: 'Todos',
    botTodosDesc: 'La cartera completa de la ruta.',
    botSoma: 'Liquidación + Pagados = los clientes del día. Quien está al día no entra en ninguno de los dos: su cuota vence después del día de la liquidación, y aparece solo en Todos.',
    legendaSubtitulo: 'Borde izquierdo de cada tarjeta. El color toma lo peor entre cobros perdidos y días de atraso de la cuota más antigua abierta.',
    legendaEntendido: 'Entendido',
    legendaDataRef: 'Contado hasta el día de la liquidación abierta ({data}), no hasta hoy.',
    legPagoLabel: 'Pago / Al día', legPagoDesc: 'Nada vencido hasta el día de la liquidación',
    legPendenteLabel: 'Pendiente', legPendenteDesc: 'Aún no es día de cobro',
    legLeveLabel: 'Atraso leve', legLeveDesc: 'Hasta 3 cobros perdidos y hasta 15 días de atraso',
    legModeradoLabel: 'Atraso moderado', legModeradoDesc: '4 a 7 cobros perdidos, o más de 15 días de atraso',
    legCriticoLabel: 'Atraso crítico', legCriticoDesc: '8 o más cobros perdidos, o más de 30 días de atraso',
  },
};

const FREQ: Record<Language, Record<string, string>> = { 
  'pt-BR': { DIARIO: 'Diário', SEMANAL: 'Semanal', QUINZENAL: 'Quinzenal', MENSAL: 'Mensal', FLEXIVEL: 'Flexível' },
  'es': { DIARIO: 'Diario', SEMANAL: 'Semanal', QUINZENAL: 'Quincenal', MENSAL: 'Mensual', FLEXIVEL: 'Flexible' },
};
const getIni = (n: string) => n.split(' ').filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() || '').join('');
const fmt = (v: number) => moeda(v);

// `normalizarBusca` saiu daqui para `utils/index.ts` em 08/11/2026, quando o
// "Resetar cliente" do extrato ganhou busca: duas buscas de nome de cliente,
// uma regua so.

// AQUI VIVIA `buscarCreditoMap`, SEM NENHUMA CHAMADA, sob o comentário
// "Saldo real = valor_saldo - credito_acumulado".
//
// A frase é FALSA: `emprestimos.valor_saldo` já vem líquido do crédito (o
// gatilho `atualizar_saldo_emprestimo` desconta antes de gravar, e CLAUDE.md
// registra a invariante). Subtrair de novo desconta duas vezes — foi o bug do
// Talles Alan Pineiros na quitação, consertado em 24/08/2026, e voltou na aba
// Todos, consertado em 27/10/2026.
//
// A função morta guardava a premissa errada à mão, pronta para a terceira
// reincidência. Quem precisar do crédito: ele vem no payload de
// `useClientesTodos` como `credito_disponivel`, para ser MOSTRADO.
const fmtData = (d: string | null | undefined) => { 
  if (!d) return ''; 
  // Se é só data (YYYY-MM-DD), formata direto
  if (d.length === 10 && d.includes('-')) {
    const [y, m, day] = d.split('-'); 
    return `${day}/${m}/${y}`; 
  }
  // Se é timestamp, converte para data local
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  return data(dt);
};
const fmtTel = (t: string) => t.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
// `corAtraso` e `borderOf` viviam aqui também, sem nenhuma chamada: quem pinta
// a borda é o próprio card. Foram removidos junto com a troca da escala para
// dias de cobrança — cópia morta de uma regra é cópia que diverge sem ninguém
// perceber, e esta já divergia: colorava por parcelas vencidas, não por dias.
// A escala agora mora em src/utils/diasCobranca.ts.
const bgOf = (_e: EmprestimoData, paga: boolean) => paga ? 'rgba(16,185,129,0.05)' : '#fff';
const isPaga = (pid: string, sd: string, set: Set<string>) => set.has(pid) || sd === 'PAGO';
const showAlert = (title: string, msg: string) => {
  if (Platform.OS === 'web') { window.alert(`${title}\n${msg}`); }
  else { Alert.alert(title, msg); }
};

export default function ClientesScreen({ navigation, route }: any) {
  const { vendedor } = useAuth();
  const trabalhaCredito = useTrabalhaCredito();
  const liqCtx = useLiquidacaoContext();
  const rotaId = route?.params?.rotaId || vendedor?.rota_id;
  // Config da rota: se trabalha aos domingos (afeta cálculo de dias de atraso)
  const [trabalhaDomingo, setTrabalhaDomingo] = useState(true);
  useEffect(() => {
    if (!rotaId) return;
    supabase.from('rotas').select('trabalha_domingo').eq('id', rotaId).single()
      // `.then(ok, erro)`: o builder do Supabase e PromiseLike e nao tem `.catch`.
      .then(({ data }) => { if (data) setTrabalhaDomingo(data.trabalha_domingo !== false); }, () => {});
  }, [rotaId]);

  // Feriados da rota: dia sem cobrança não é atraso do cliente — a rota não
  // passou. Mesma regra do domingo. Sem esta carga o atraso volta a contar
  // feriado, que foi metade do bug relatado pelo campo.
  const [feriadosRota, setFeriadosRota] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!rotaId) { setFeriadosRota(new Set()); return; }
    supabase.from('feriados_rota').select('data').eq('rota_id', rotaId)
      .then(({ data, error }) => {
        if (error) { console.error('Erro ao carregar feriados da rota:', error); return; }
        setFeriadosRota(new Set((data || []).map((f: any) => String(f.data).substring(0, 10))));
      });
  }, [rotaId]);

  // Objeto estável: recriá-lo a cada render remontaria o memo dos cards.
  const configCobranca = React.useMemo(
    () => ({ trabalhaDomingo, feriados: feriadosRota }),
    [trabalhaDomingo, feriadosRota],
  );
  // data_liquidacao = campo DATE puro sem timezone (adicionado na migration 09)
  // Fallback: data_abertura.substring(0,10) sem conversão UTC
  // Último fallback: data local do dispositivo
  const _liqAtual = liqCtx.liquidacaoAtual as any;

  // ═══════════════════════════════════════════════════════════════════════
  // ORIGEM ÚNICA DO PAR (liqId, dataLiq)
  //
  // `liqId` e `dataLiq` DEVEM sair sempre da MESMA fonte. Antes eram duas
  // cascatas independentes de `||`, e bastava um dos campos do contexto ser
  // limpo sem os outros para produzir um par corrompido — por exemplo
  // `liqId` do dia 17 combinado com `dataLiq` de hoje, fazendo a RPC devolver
  // um conjunto de clientes que não corresponde a dia nenhum.
  //
  // A "seleção de visualização" vive partida em três campos do contexto
  // (modoVisualizacao / liquidacaoIdVisualizacao / dataVisualizacao), escritos
  // por caminhos diferentes. Aqui ela só é aceita se os TRÊS concordarem;
  // qualquer estado pela metade é tratado como "sem seleção".
  // ═══════════════════════════════════════════════════════════════════════
  const vizCoerente = !!(
    liqCtx.modoVisualizacao &&
    liqCtx.liquidacaoIdVisualizacao &&
    liqCtx.dataVisualizacao
  );
  const routeCoerente = !!(route?.params?.liquidacaoId || route?.params?.dataLiquidacao);
  const statusLiq = liqCtx.liquidacaoAtual?.status;
  const abertaCoerente = !!(
    (statusLiq === 'ABERTO' || statusLiq === 'ABERTA' || statusLiq === 'REABERTO') &&
    liqCtx.liquidacaoAtual?.id
  );

  const hojeStr = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; };

  let liqId: string | null = null;
  let dataLiq: string;
  if (vizCoerente) {
    liqId = liqCtx.liquidacaoIdVisualizacao;
    dataLiq = liqCtx.dataVisualizacao as string;
  } else if (routeCoerente) {
    liqId = route?.params?.liquidacaoId || null;
    dataLiq = route?.params?.dataLiquidacao || hojeStr();
  } else if (abertaCoerente) {
    liqId = liqCtx.liquidacaoAtual?.id || null;
    dataLiq = _liqAtual?.data_liquidacao?.substring(0, 10)
      || (_liqAtual?.data_abertura ? _liqAtual.data_abertura.substring(0, 10) : null)
      || hojeStr();
  } else {
    // Sem seleção coerente: nada de liquidação é carregado (só a aba Todos).
    liqId = null;
    dataLiq = hojeStr();
  }

  // A NOTA leva liquidação e dia como um PAR (22/11/2026). As props usavam
  // `liqId || liquidacaoAtual.id` para a liquidação e `dataLiq` (que cai em
  // HOJE sem seleção coerente) para o dia — duas réguas, e a nota nascia com
  // a liquidação de um dia e a data de outro.
  const liqNotaId = liqId || liqCtx.liquidacaoAtual?.id || undefined;
  const dataNota = liqId
    ? dataLiq
    : (liqCtx.liquidacaoAtual?.data_liquidacao?.substring(0, 10) || dataLiq);

  // Dia operacional da tela: a liquidação em foco. É contra ela que se decide
  // o que está vencido — não contra o status do banco, que o trigger
  // atualizar_saldo_parcela grava comparando com CURRENT_DATE. Numa liquidação
  // retroativa aquele status marca como vencida parcela que ainda nem venceu.
  const dataOperacionalTela = dataLiq || new Date().toISOString().substring(0, 10);

  const isViz = vizCoerente || route?.params?.isVisualizacao || false;

  // FASE 2.1 — quando a tela está na liquidação ABERTA, o CONTEXTO é a fonte
  // única: o hook não busca sozinho, só espelha o cache (sem busca duplicada).
  // Visualização ou navegação por route-param => modo autônomo (busca direto).
  // Sem liquidação selecionada não existe "liquidação" nem "pagos" para
  // mostrar — só a aba Todos. Nada de liquidação é buscado.
  const temSelecaoLiq = !!liqId;

  const usarCacheCtx = !!(
    !isViz &&
    !route?.params?.liquidacaoId &&
    !route?.params?.dataLiquidacao &&
    liqId && liqId === liqCtx.liquidacaoAtual?.id
  );
  const seedClientes = usarCacheCtx ? {
    raw: liqCtx.clientesRaw,
    pagasSet: liqCtx.pagasSet,
    pagMap: liqCtx.pagMap,
    clientesPagosNaLiq: liqCtx.clientesPagosNaLiq,
    ordemRotaMap: liqCtx.ordemRotaMap,
    updatedAt: liqCtx.clientesUpdatedAt,
  } : undefined;
  const {
    raw, setRaw,
    pagasSet, setPagasSet,
    pagMap, setPagMap,
    clientesPagosNaLiq, setClientesPagosNaLiq,
    ordemRotaMap, setOrdemRotaMap,
    loading, setLoading,
    revalidando,
    refreshing, setRefreshing,
    loadLiq,
    atualizarSaldoLocalLiq,
  } = useClientesLiquidacao({
    rotaId,
    dataLiq,
    liqId,
    enabled: !usarCacheCtx && temSelecaoLiq,
    seed: seedClientes,
    // ⚠️ recarregarTUDO, não só os clientes.
    // `recarregarClientes` relê a lista do dia mas NÃO relê a linha de
    // `liquidacoes_diarias`. Com isso, nenhum caminho de refresh desta tela
    // (puxar para atualizar, voltar o foco, pós-pagamento) enxergava uma
    // mudança de status feita pelo admin no painel — reabertura, fechamento.
    // O objeto ficava velho em memória até a tela ser destruída e remontada,
    // que é o "só funciona saindo e entrando do sistema" relatado pelo campo.
    onReload: liqCtx.recarregarTudo,
  });

  const lang = liqCtx.language || 'pt-BR';
  // Se não há liquidação aberta, força tab "todos"
  const [tab, setTab] = useState<TabAtiva>(!liqId ? 'todos' : 'liquidacao');

  const {
    todosList, setTodosList,
    loadTodos,
    todosCount,
    todosUpdatedAt,
    loadTodosClientes,
    atualizarSaldoLocalTodos,
  } = useClientesTodos({ rotaId, dataOperacional: dataOperacionalTela, setOrdemRotaMap, setRefreshing });
  const [modalLegendaVisible, setModalLegendaVisible] = useState(false);
  const [busca, setBusca] = useState('');

  // Drawer de filtros
  const [drawerVisible, setDrawerVisible] = useState(false);
  // Drawer animação: começa fora (DRAWER_WIDTH) e anima para 0 (visível)
  const drawerAnim = useRef(new Animated.Value(DRAWER_WIDTH)).current;

  const openDrawer = useCallback(() => {
    setDrawerVisible(true);
    Animated.timing(drawerAnim, { toValue: 0, duration: 250, useNativeDriver: true }).start();
  }, [drawerAnim]);

  const closeDrawer = useCallback(() => {
    Animated.timing(drawerAnim, { toValue: DRAWER_WIDTH, duration: 200, useNativeDriver: true }).start(() => setDrawerVisible(false));
  }, [drawerAnim]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [empIdxMap, setEmpIdxMap] = useState<Record<string, number>>({});
  const [filtro, setFiltro] = useState<FiltroLiquidacao>('todos');
  // 'DIA' = só quem tem parcela vencendo na data da liquidação (mesma base de
  // clientes_iniciais). 'CARREGADOS' inclui os atrasados de dias anteriores,
  // que também vão para a rota. Começa em CARREGADOS para não mudar o que o
  // vendedor já enxerga hoje.
  const [filtroVencimento, setFiltroVencimento] = useState<'todos' | 'dia' | 'atrasados'>('todos');
  const [ord, setOrd] = useState<OrdenacaoLiquidacao>('rota');
  const [showOrd, setShowOrd] = useState(false);

  const [expandedTodos, setExpandedTodos] = useState<string | null>(null);
  const [filtroTipo, setFiltroTipo] = useState<string>('todos');
  const [filtroStatus, setFiltroStatus] = useState<string>('todos');
  const [filtroFrequencia, setFiltroFrequencia] = useState<string>('todos');
  // Dia programado dos empréstimos SEMANAL. Lido sob demanda — não vem no
  // payload da liquidação. Ver services/diasSemanaEmprestimos.ts.
  const [diasSemana, setDiasSemana] = useState<MapaDiasSemana>({});
  const [filtroDiaSemana, setFiltroDiaSemana] = useState<number | null>(null);

  // ⚠ Sair de SEMANAL desmarca o dia. Os chips S-T-Q-Q-S-S-D so sao
  // DESENHADOS quando a frequencia e SEMANAL (`breadcrumbDias`), mas o filtro
  // seguia sendo APLICADO depois — e com efeito devastador: `diasSemana` so e
  // preenchido para emprestimo SEMANAL, entao um emprestimo DIARIO tem lista
  // vazia, `.includes()` da falso e a lista fica VAZIA, sem nada na tela
  // explicando por que.
  //
  // Desenhar e aplicar tinham de ser a mesma condicao. Esta e a forma geral do
  // que o Julio relatou em 07/11/2026 — "sem manter filtros ocultos ativos".
  useEffect(() => {
    if (filtroFrequencia !== 'SEMANAL' && filtroDiaSemana != null) {
      setFiltroDiaSemana(null);
    }
  }, [filtroFrequencia, filtroDiaSemana]);

  const [showProximosDias, setShowProximosDias] = useState(false);
  const [showFiltroTipo, setShowFiltroTipo] = useState(false);
  const [showFiltroStatus, setShowFiltroStatus] = useState(false);
  const [ocultarLiquidacao, setOcultarLiquidacao] = useState(false);

  // Sinaliza se há algum filtro do drawer ativo (bolinha vermelha no ícone)
  // ⚠ `filtroDiaSemana` entra aqui, e faltava. Sem ele, um dia da semana
  // marcado nao acendia a bolinha do botao de filtros: o filtro estava ativo e
  // nada na tela dizia isso. Relato do Julio em 07/11/2026.
  const temFiltroAtivo = filtro !== 'todos' || filtroTipo !== 'todos' || filtroStatus !== 'todos' || filtroFrequencia !== 'todos' || filtroDiaSemana != null || ocultarLiquidacao;

  // Reordenação de clientes
  const [modoReordenar, setModoReordenar] = useState(false);
  const [listaReordenar, setListaReordenar] = useState<ClienteTodos[]>([]);
  const [salvandoOrdem, setSalvandoOrdem] = useState(false);

  // Refs das FlatLists para alphabet sidebar
  const flatListLiqRef = useRef<FlatList>(null);
  const flatListTodosRef = useRef<FlatList>(null);

  // Alphabet sidebar
  const [activeLetterLiq, setActiveLetterLiq] = useState<string | null>(null);
  const [activeLetterTodos, setActiveLetterTodos] = useState<string | null>(null);
  const [empIdxTodos, setEmpIdxTodos] = useState<Record<string, number>>({});

  // Estados dos Modais
  const [modalParcelasVisible, setModalParcelasVisible] = useState(false);
  const [modalPagamentoVisible, setModalPagamentoVisible] = useState(false);
  // ⭐ Menu de pagamento (5 opções) — aparece ao tocar "Pagar"
  const [menuPagamentoVisible, setMenuPagamentoVisible] = useState(false);
  // Modo do modal de pagamento: 'livre' (campo editável) ou 'quitar' (valor = saldo)
  const [modoPagamento, setModoPagamento] = useState<'parcela' | 'livre' | 'quitar'>('parcela');
  // ⭐ Modal de confirmação próprio (Alert nativo não aparece sobre Modal no Android)
  const [compacto, setCompacto] = useState(false);

  const [confirmModal, setConfirmModal] = useState<{
    visible: boolean; titulo: string; mensagem: string; corConfirmar?: string;
    detalhes?: LinhaConfirm[]; aviso?: string; onConfirmar: () => void;
  }>({ visible: false, titulo: '', mensagem: '', onConfirmar: () => {} });
  // ⭐ Tela nova "Pagar mais de 1 parcela" (com cascata de crédito)
  const [multiplasVisible, setMultiplasVisible] = useState(false);
  const [multiplasParcelas, setMultiplasParcelas] = useState<ParcelaModal[]>([]);
  const [loadingMultiplas, setLoadingMultiplas] = useState(false);
  // ⭐ Popup "Valor livre" (mínimo, 2 passos: campo + cenário)
  const [valorLivreVisible, setValorLivreVisible] = useState(false);
  const [modalEstornoVisible, setModalEstornoVisible] = useState(false);
  const [parcelasModal, setParcelasModal] = useState<ParcelaModal[]>([]);
  const [loadingParcelas, setLoadingParcelas] = useState(false);
  const [pagamentosDetalhados, setPagamentosDetalhados] = useState<Map<string, PagamentoDetalhe[]>>(new Map());
  const [solicitacoesRenovacaoMap, setSolicitacoesRenovacaoMap] = useState<Map<string, {
    solic_id: string; status: string;
    valor_solicitado: number; valor_limite: number; emprestimo_id: string | null;
  }>>(new Map());
  const [creditoDisponivel, setCreditoDisponivel] = useState(0);
  // Tela de parcelas (layout C, 18/11/2026): resumo do topo e o Renovar.
  const [emprestimoResumoModal, setEmprestimoResumoModal] = useState<EmprestimoResumo | null>(null);
  const [jaRenovadoModal, setJaRenovadoModal] = useState(false);
  // Cliente da tela de Parcelas está SUSPENSO: ela vira só consulta (30/11/2026).
  const [clienteSuspensoModal, setClienteSuspensoModal] = useState(false);
  const [telefoneModal, setTelefoneModal] = useState<string | null>(null);
  const [clienteModal, setClienteModal] = useState<{ id: string; nome: string; emprestimo_id: string; emprestimo_status?: string; saldo_emprestimo?: number } | null>(null);
  
  const [parcelaPagamento, setParcelaPagamento] = useState<ParcelaModal | null>(null);
  const [dadosPagamento, setDadosPagamento] = useState<any>(null);

  /**
   * A conta da QUITAÇÃO, nos mesmos termos de `fn_quitar_emprestimo`.
   *
   * Ela exige `p_valor_pagamento` igual a `Σ parcelas abertas − LEAST(crédito,
   * Σ abertas)`, com tolerância de 1 centavo nas duas direções, e recusa fora
   * disso. Enquanto a tela mandava `emprestimos.valor_saldo`, a quitação
   * FALHAVA nos 24 empréstimos em que aquela coluna difere da soma das
   * parcelas por centavos (máximo 0,39 — medido em 08/11/2026, todos com
   * crédito zero, pior caso `denise peluquería` na 7.1 BendCredit). É o mesmo
   * defeito que o web tinha, consertado lá no mesmo dia.
   *
   * `null` enquanto carrega ou quando a consulta falha; nesse caso as telas
   * caem na derivação antiga, que acerta em 2.579 dos 2.603 quitáveis.
   */
  const [quitacaoInfo, setQuitacaoInfo] = useState<
    { bruto: number; credito: number; dinheiro: number } | null
  >(null);
  const [loadingDadosPagamento, setLoadingDadosPagamento] = useState(false);
  // ⭐ Dados extras para o fluxo de 2 passos do PagamentoModal (cenário + faixa de parcial)
  const [emprestimoInfoPag, setEmprestimoInfoPag] = useState<{ valor_total: number; total_pago: number } | null>(null);
  const [pagamentosParciaisPag, setPagamentosParciaisPag] = useState<{ valor: number; dataLiq: string | null }[]>([]);
  const [valorPagamento, setValorPagamento] = useState('');
  const [usarCredito, setUsarCredito] = useState(false);
  const [formaPagamento, setFormaPagamento] = useState('DINHEIRO');
  const { gpsStatus, coords, carregarGPS } = useGPSTracking();
  const [processando, setProcessando] = useState(false);

  // Notas
  const [modalNotaVisible, setModalNotaVisible] = useState(false);
  const [notaClienteId, setNotaClienteId] = useState<string | null>(null);
  const [notaClienteNome, setNotaClienteNome] = useState<string | null>(null);
  const [notaEmprestimoId, setNotaEmprestimoId] = useState<string | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [notasCountMap, setNotasCountMap] = useState<Map<string, number>>(new Map());
  const [modalNotasClienteVisible, setModalNotasClienteVisible] = useState(false);
  const [notasClienteId, setNotasClienteId] = useState<string | null>(null);
  const [notasClienteNome, setNotasClienteNome] = useState<string | null>(null);
  const [modalDetalhesVisible, setModalDetalhesVisible] = useState(false);
  const [detalhesCliente, setDetalhesCliente] = useState<{ id: string; nome: string; telefone?: string | null; documento?: string | null; endereco?: string | null; codigo_cliente?: string | number | null } | null>(null);

  // ⭐ Estados para "Não Pago"
  const [naoPagosSet, setNaoPagosSet] = useState<Set<string>>(new Set());
  const [modalNaoPagoVisible, setModalNaoPagoVisible] = useState(false);
  const [naoPagoParcelaInfo, setNaoPagoParcelaInfo] = useState<{
    parcela_id: string;
    numero_parcela: number;
    valor_parcela: number;
    valor_saldo: number;
    emprestimo_id: string;
  } | null>(null);
  const [naoPagoClienteInfo, setNaoPagoClienteInfo] = useState<{ id: string; nome: string } | null>(null);
  const [naoPagoObservacao, setNaoPagoObservacao] = useState('');
  const [salvandoNaoPago, setSalvandoNaoPago] = useState(false);

  const [parcelaEstorno, setParcelaEstorno] = useState<ParcelaModal | null>(null);
  const [motivoEstorno, setMotivoEstorno] = useState('');
  // Os RECEBIMENTOS vivos da parcela, e qual deles o vendedor escolheu
  // desfazer. Com um só a tela não muda; com dois ou mais ele escolhe, e
  // sem isto o estorno apagaria todos — o desastre de 02/10/2026.
  // Ver sql/2026-11-14_estorno_mira_a_operacao.sql
  const [recebimentosEstorno, setRecebimentosEstorno] = useState<RecebimentoEstorno[]>([]);
  const [operacaoEstorno, setOperacaoEstorno] = useState<string | null>(null);

  // Configurações do vendedor e autorização de estorno
  const [configVendedor, setConfigVendedor] = useState<{
    permitir_exclusao_parcelas: boolean;
    imprimir_compartilhar_recibo: boolean;
  } | null>(null);

  // O RECIBO SÓ APARECE SE O ADMIN LIGOU.
  //
  // `imprimir_compartilhar_recibo` é a chave "Imprimir Recibos" do cadastro do
  // vendedor no web — ela já existia e descrevia exatamente isto. Desligada, o
  // pagamento termina como sempre terminou.
  const [reciboDados, setReciboDados] = useState<DadosPagamentoRecibo | null>(null);
  const [modalAutorizacaoEstornoVisible, setModalAutorizacaoEstornoVisible] = useState(false);
  const [motivoSolicitacaoEstorno, setMotivoSolicitacaoEstorno] = useState('');
  const [enviandoSolicitacaoEstorno, setEnviandoSolicitacaoEstorno] = useState(false);
  const [parcelaAguardandoAutorizacao, setParcelaAguardandoAutorizacao] = useState<ParcelaModal | null>(null);

  const t = textos[lang];

  // Helper para alertas que funciona no web e mobile
  const showAlert = useCallback((titulo: string, mensagem: string) => {
    if (Platform.OS === 'web') {
      window.alert(`${titulo}\n\n${mensagem}`);
    } else {
      Alert.alert(titulo, mensagem);
    }
  }, []);


  // Carregar configurações do vendedor (permitir_exclusao_parcelas)
  //
  // ⚠️ RELIDA A CADA FOCO DA TELA, não só na montagem.
  //
  // Esta é uma aba: fica montada a sessão inteira. Com a carga só na montagem,
  // o vendedor guardava a configuração de quando entrou no app e o admin
  // ativar a restrição hoje não o alcançava — ele seguia estornando sem
  // autorização até fechar e reabrir o app.
  //
  // Como isso costumava acontecer no dia seguinte, parecia que a restrição só
  // valia "ao chegar na data atual" e não nos dias retroativos. Não há regra
  // de data em lugar nenhum: era cache de sessão.
  //
  // As restrições de venda e de movimentação não têm esse problema — as telas
  // delas são criadas a cada uso e releem `restricoes_vendedor` ao montar.
  const carregarConfigVendedor = useCallback(async () => {
    if (!vendedor?.id) {
      console.log('[CONFIG] Vendedor não disponível ainda');
      return;
    }
    console.log('[CONFIG] Carregando config para vendedor:', vendedor.id);
    try {
      const { data, error } = await supabase
        .from('configuracoes_vendedor')
        .select('permitir_exclusao_parcelas, imprimir_compartilhar_recibo')
        .eq('vendedor_id', vendedor.id)
        .maybeSingle();
      
      console.log('[CONFIG] Resposta:', { data, error });
      
      if (!error && data) {
        const raw = data.permitir_exclusao_parcelas;
        // Normaliza para boolean: aceita true, "true", 1, "1".
        // Só é false se explicitamente false/"false"/0. Ausente (null) → true.
        const permite = raw == null
          ? true
          : (raw === true || String(raw).toLowerCase() === 'true' || String(raw) === '1');
        console.log('[CONFIG] permitir_exclusao_parcelas raw =', raw, '→', permite);
        // Recibo é o contrário do estorno: ausente (null) → DESLIGADO.
        // Ligar sozinho faria aparecer uma tela nova no fim de cada
        // pagamento para todo vendedor do sistema, sem ninguém ter pedido.
        setConfigVendedor({
          permitir_exclusao_parcelas: permite,
          imprimir_compartilhar_recibo: (data as any).imprimir_compartilhar_recibo === true,
        });
      } else {
        // Se não existir configuração, permitir por padrão
        console.log('[CONFIG] Sem config, usando default true');
        setConfigVendedor({ permitir_exclusao_parcelas: true, imprimir_compartilhar_recibo: false });
      }
    } catch (e) {
      console.log('[CONFIG] Erro ao carregar config vendedor:', e);
      setConfigVendedor({ permitir_exclusao_parcelas: true, imprimir_compartilhar_recibo: false });
    }
  }, [vendedor?.id]);

  // Carga inicial. A releitura ao voltar para a tela fica no useFocusEffect.
  useEffect(() => { carregarConfigVendedor(); }, [carregarConfigVendedor]);

  // Ref porque o useFocusEffect tem lista de dependências vazia e leria uma
  // closure velha — mesmo padrão dos outros loaders desta tela.
  const carregarConfigVendedorRef = useRef(carregarConfigVendedor);
  useEffect(() => { carregarConfigVendedorRef.current = carregarConfigVendedor; }, [carregarConfigVendedor]);

  // Iniciar GPS ao montar a tela (não esperar abrir modal)
  
  // ─── REORDENAÇÃO DE CLIENTES ─────────────────────────────────────────────

  const moverItem = useCallback((fromIndex: number, toIndex: number) => {
    setListaReordenar(prev => {
      const lista = [...prev];
      const [item] = lista.splice(fromIndex, 1);
      lista.splice(toIndex, 0, item);
      return lista;
    });
  }, []);

  const moverParaPosicao = useCallback((fromIndex: number, novaPosicao: number) => {
    const toIndex = Math.max(0, Math.min(novaPosicao - 1, listaReordenar.length - 1));
    moverItem(fromIndex, toIndex);
  }, [listaReordenar.length, moverItem]);

  const cancelarReordenar = useCallback(() => {
    setModoReordenar(false);
    setListaReordenar([]);
  }, []);

  const salvarOrdem = useCallback(async () => {
    if (!rotaId || listaReordenar.length === 0) return;
    setSalvandoOrdem(true);
    try {
      const upserts = listaReordenar.map((c, i) => ({
        rota_id: rotaId,
        cliente_id: c.id,
        ordem: i + 1,
      }));
      const { error } = await supabase
        .from('ordem_rota_cliente')
        .upsert(upserts, { onConflict: 'rota_id,cliente_id' });
      if (error) throw error;
      const m = new Map<string, number>();
      listaReordenar.forEach((c, i) => m.set(c.id, i + 1));
      setOrdemRotaMap(m);
      setModoReordenar(false);
      setListaReordenar([]);
    } catch (e: any) {
      Alert.alert('Erro', mensagemErro(e, 'Não foi possível salvar a ordem.'));
    } finally {
      setSalvandoOrdem(false);
    }
  }, [rotaId, listaReordenar]);

  // ⭐ Carregar não pagos da liquidação atual
  const carregarNaoPagos = useCallback(async () => {
    if (!liqId) {
      setNaoPagosSet(new Set());
      return;
    }
    try {
      const { data, error } = await supabase.rpc('fn_listar_nao_pagos_liquidacao', {
        p_liquidacao_id: liqId
      });
      if (!error && data) {
        const set = new Set<string>();
        data.forEach((np: any) => set.add(np.parcela_id));
        setNaoPagosSet(set);
      }
    } catch (e) {
      console.error('Erro ao carregar não pagos:', e);
    }
  }, [liqId]);

  // Carregar não pagos quando liquidação mudar
  useEffect(() => {
    carregarNaoPagos();
  }, [carregarNaoPagos]);

  // ⭐ Abrir modal de não pago
  const abrirNaoPago = useCallback((
    parcelaInfo: { parcela_id: string; numero_parcela: number; valor_parcela: number; valor_saldo: number; emprestimo_id: string },
    clienteInfo: { id: string; nome: string }
  ) => {
    setNaoPagoParcelaInfo(parcelaInfo);
    setNaoPagoClienteInfo(clienteInfo);
    setNaoPagoObservacao('');
    setModalNaoPagoVisible(true);
  }, []);

  // ⭐ Registrar não pago
  const registrarNaoPago = useCallback(async () => {
    if (!liqId || !naoPagoParcelaInfo || !naoPagoClienteInfo) return;
    
    setSalvandoNaoPago(true);
    try {
      const { data, error } = await supabase.rpc('fn_registrar_nao_pago', {
        p_liquidacao_id: liqId,
        p_cliente_id: naoPagoClienteInfo.id,
        p_emprestimo_id: naoPagoParcelaInfo.emprestimo_id,
        p_parcela_id: naoPagoParcelaInfo.parcela_id,
        p_observacao: naoPagoObservacao.trim() || null,
        p_latitude: coords?.lat || null,
        p_longitude: coords?.lng || null,
        p_user_id: vendedor?.user_id || null,
      });

      if (error) throw error;

      const res = Array.isArray(data) ? data[0] : data;
      if (res?.sucesso) {
        // Atualizar set local
        setNaoPagosSet(prev => new Set([...prev, naoPagoParcelaInfo.parcela_id]));
        setModalNaoPagoVisible(false);
        showAlert('OK', res.mensagem || (lang === 'es' ? 'Cliente registrado como no pagó' : 'Cliente registrado como não pagou'));
      } else {
        showAlert('Erro', res?.mensagem || 'Erro ao registrar');
      }
    } catch (e: any) {
      showAlert('Erro', mensagemErro(e, 'Erro ao registrar não pago'));
    } finally {
      setSalvandoNaoPago(false);
    }
  }, [liqId, naoPagoParcelaInfo, naoPagoClienteInfo, naoPagoObservacao, coords, vendedor?.user_id, lang, showAlert]);


  // Buscar contagem de notas por cliente quando lista muda
  useEffect(() => {
    const ids = new Set<string>();
    raw.forEach(r => ids.add(r.cliente_id));
    todosList.forEach(c => ids.add(c.id));
    if (ids.size === 0) return;
    buscarNotasCountPorClientes(Array.from(ids), vendedor?.id).then(setNotasCountMap);
  }, [raw.length, todosList.length]);
  
  // ⭐ Aba x seleção de liquidação
  //    Antes esta troca dependia de `temLiquidacaoAberta`, que é sempre false
  //    ao visualizar uma liquidação FECHADA — a aba ficava presa em "Todos"
  //    mesmo com os dados carregados (a lista existe, mas com height: 0).
  //    Agora reage a `liqId`, que cobre aberta e visualização.
  const tabManualRef = useRef(false);
  useEffect(() => {
    if (!liqId) {
      // Sem seleção: só existe "Todos". Volta a permitir troca automática.
      setTab('todos');
      tabManualRef.current = false;
      return;
    }
    if (!tabManualRef.current) setTab('liquidacao');
  }, [liqId]);

  // ⭐ Observar sinal de reset de filtro (disparado após reset de cliente no extrato)
  // Quando o reset é feito, recarrega clientes E desmarca o breadcrumb "pagos"
  useEffect(() => {
    if (liqCtx.resetFiltroSinal > 0) {
      setFiltro('todos');
      loadLiq(true);
    }
  }, [liqCtx.resetFiltroSinal]);

  // ⭐ Limpar TODOS os filtros quando a data operacional muda (virada de dia).
  // Filtros podem ficar ativos durante o mesmo dia, mas não devem persistir no
  // dia seguinte — senão escondem clientes e geram confusão (ex.: "7 na
  // liquidação, 0 na lista"). Vale para qualquer mudança de dia: nova
  // liquidação, troca de dia na visualização, ou o dia real virar.
  const dataOperacionalRef = useRef<string | null>(null);
  useEffect(() => {
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      console.log('🔎 DATA_OP_EFFECT', { anterior: dataOperacionalRef.current, atual: dataLiq });
    }
    if (dataOperacionalRef.current === null) {
      // primeira montagem: só registra, não limpa (respeita filtro recém-aplicado)
      dataOperacionalRef.current = dataLiq;
      return;
    }
    if (dataOperacionalRef.current !== dataLiq) {
      // a data mudou → limpa todos os filtros
      if (typeof __DEV__ !== 'undefined' && __DEV__) console.log('🔎 LIMPANDO FILTROS (dia mudou)');
      setFiltro('todos');
      setBusca('');
      setFiltroTipo('todos');
      setFiltroStatus('todos');
      setFiltroFrequencia('todos');
      setFiltroDiaSemana(null); // faltava: sobrevivia a virada do dia
      dataOperacionalRef.current = dataLiq;
    }
  }, [dataLiq]);

  // ⭐ Recarregar lista ao voltar para a tela (após criar novo empréstimo, renovar, etc)
  const isFirstMount = useRef(true);

  // ═══════════════════════════════════════════════════════════════════════
  // REFS DE LEITURA DO FOCUS EFFECT
  //
  // O useFocusEffect do React Navigation re-executa o callback sempre que a
  // IDENTIDADE dele muda — não só quando a tela ganha foco. Antes, `tab`
  // estava nas dependências do useCallback: cada toque no segmentado recriava
  // o callback, o efeito rodava de novo e disparava refetch + query de
  // solicitações. Como loadTodosClientes(true) faz setLoadTodos(true), a lista
  // era substituída por um spinner de tela cheia — parecia recarga da tela.
  //
  // Agora tudo que o efeito precisa LER vive em refs, e as deps são [].
  // O callback só roda em foco real. Trocar de aba = só trocar visibilidade.
  //
  // ⚠️ Refs (e não closures) são obrigatórias aqui: com deps [], valores
  // capturados no corpo do callback ficariam congelados na montagem.
  // ═══════════════════════════════════════════════════════════════════════
  const tabRef = useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);

  const clientesUpdatedAtRef = useRef(0);
  useEffect(() => { clientesUpdatedAtRef.current = liqCtx.clientesUpdatedAt || 0; }, [liqCtx.clientesUpdatedAt]);

  const todosUpdatedAtRef = useRef(0);
  useEffect(() => { todosUpdatedAtRef.current = todosUpdatedAt || 0; }, [todosUpdatedAt]);

  // Carimbo de invalidação vinda do contexto (venda/renegociação recém-criada).
  // Em ref pelo mesmo motivo dos dois acima: o useFocusEffect tem lista de
  // dependências vazia e leria uma closure velha.
  const invalidadosEmRef = useRef(0);
  useEffect(() => { invalidadosEmRef.current = liqCtx.clientesInvalidadosEm || 0; }, [liqCtx.clientesInvalidadosEm]);

  const loadLiqRef = useRef(loadLiq);
  useEffect(() => { loadLiqRef.current = loadLiq; }, [loadLiq]);

  const loadTodosClientesRef = useRef(loadTodosClientes);
  useEffect(() => { loadTodosClientesRef.current = loadTodosClientes; }, [loadTodosClientes]);

  // Solicitações RENOVACAO_EXCEDE_ANTERIOR da rota — função única,
  // usada tanto na montagem quanto ao reganhar foco.
  const carregarSolicitacoesRenovacao = useCallback(async () => {
    if (!rotaId) return;
    const { data } = await supabase
      .from('solicitacoes_autorizacao')
      .select('id, cliente_id, status, valor_solicitado, valor_limite, emprestimo_id')
      .eq('rota_id', rotaId)
      .eq('tipo_solicitacao', 'RENOVACAO_EXCEDE_ANTERIOR')
      .in('status', ['PENDENTE', 'APROVADO'])
      .order('created_at', { ascending: false });
    const m = new Map<string, { solic_id: string; status: string; valor_solicitado: number; valor_limite: number; emprestimo_id: string | null }>();
    (data || []).forEach((s: any) => { if (!m.has(s.cliente_id)) m.set(s.cliente_id, { solic_id: s.id, status: s.status, valor_solicitado: s.valor_solicitado || 0, valor_limite: s.valor_limite || 0, emprestimo_id: s.emprestimo_id }); });
    setSolicitacoesRenovacaoMap(m);
  }, [rotaId]);

  const carregarSolicitacoesRef = useRef(carregarSolicitacoesRenovacao);
  useEffect(() => { carregarSolicitacoesRef.current = carregarSolicitacoesRenovacao; }, [carregarSolicitacoesRenovacao]);

  useFocusEffect(
    useCallback(() => {
      // Na primeira montagem, não recarrega (os outros useEffects já fazem isso)
      if (isFirstMount.current) {
        isFirstMount.current = false;
        return;
      }

      // Ao voltar para a tela, só recarrega se os dados DA ABA ATIVA estão
      // stale (>30s). Cada aba tem seu próprio timestamp: antes, o de "Todos"
      // era avaliado pelo clientesUpdatedAt da liquidação, sem relação nenhuma.
      const agora = Date.now();
      const tabAtual = tabRef.current;
      const ultimaCarga = tabAtual === 'liquidacao'
        ? clientesUpdatedAtRef.current
        : todosUpdatedAtRef.current;
      const stale = agora - ultimaCarga > 30000;

      // Furo controlado na regra dos 30s: quando o próprio app criou ou alterou
      // um empréstimo (venda, renegociação, renovação), os dados estão obsoletos
      // por definição — não importa há quanto tempo foram carregados. Sem isto,
      // quem voltava da NovaVenda em menos de 30s via o card velho e achava que
      // o sistema tinha demorado a atualizar.
      const invalidado = invalidadosEmRef.current > ultimaCarga;

      if (stale || invalidado) {
        console.log('🔄 useFocusEffect: recarregando aba', tabAtual,
          invalidado ? '(dados invalidados por ação do app)' : '(stale)');
        if (tabAtual === 'liquidacao') loadLiqRef.current();
        else loadTodosClientesRef.current(true);
      } else {
        console.log('✅ useFocusEffect: Dados frescos, sem recarregar');
      }

      // Solicitações podem ter mudado ao voltar de NovaVenda
      carregarSolicitacoesRef.current();

      // ⭐ E as restrições do vendedor: o admin pode tê-las alterado no painel
      // enquanto o app estava aberto. Sem esta releitura, a trava de estorno
      // valia só a partir do próximo login. Consulta de uma linha, sem peso.
      carregarConfigVendedorRef.current();
    }, [])
  );

  // Carrega solicitações RENOVACAO_EXCEDE_ANTERIOR da rota ao montar
  useEffect(() => {
    carregarSolicitacoesRenovacao();
  }, [carregarSolicitacoesRenovacao]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    // Rede de segurança: garante que o spinner SEMPRE desligue, mesmo que
    // loadLiq/loadTodosClientes não resolvam (corrida no contexto, promise
    // pendente, early-return sem desligar). Antes, um desses caminhos deixava
    // o refreshing preso em true — o "carregando infinito" que só saía ao
    // sair e voltar da tela.
    const timeout = setTimeout(() => setRefreshing(false), 8000);
    try {
      if (tab === 'liquidacao') {
        await loadLiq(true);
      } else {
        await loadTodosClientes(true);
      }
    } catch (e) {
      console.error('Erro no refresh:', e);
    } finally {
      clearTimeout(timeout);
      setRefreshing(false);
    }
  }, [tab, loadLiq, loadTodosClientes]);

  const abrirParcelas = useCallback(async (clienteId: string, clienteNome: string, emprestimoId: string, empStatus?: string) => {
    setClienteModal({ id: clienteId, nome: clienteNome, emprestimo_id: emprestimoId, emprestimo_status: empStatus });
    setModalParcelasVisible(true);
    setLoadingParcelas(true);
    setParcelasModal([]);
    setPagamentosDetalhados(new Map());
    setCreditoDisponivel(0);
    setEmprestimoResumoModal(null);
    setJaRenovadoModal(false);
    setClienteSuspensoModal(false);
    setTelefoneModal(null);
    try {
      // Resumo do topo, "já renovado" e telefone (para o Renovar) numa onda só,
      // em paralelo. Renovação CANCELADA não conta — mesma regra do card
      // (clientesLiquidacaoRepo, caso joyce 16/11/2026). Falha aqui não
      // derruba a lista: o topo some e o Renovar fica como estava.
      const [empRes, sucRes, cliRes] = await Promise.all([
        supabase.from('emprestimos')
          .select('status, tipo_emprestimo, valor_principal, valor_total, valor_saldo, numero_parcelas, frequencia_pagamento')
          .eq('id', emprestimoId).single(),
        supabase.from('emprestimos').select('id')
          .eq('emprestimo_origem_id', emprestimoId).neq('status', 'CANCELADO').limit(1),
        supabase.from('clientes').select('telefone_celular, status').eq('id', clienteId).maybeSingle(),
      ]);
      const emp: any = empRes.data;
      if (emp) {
        setEmprestimoResumoModal({
          status: emp.status,
          tipo_emprestimo: emp.tipo_emprestimo,
          valor_principal: Number(emp.valor_principal || 0),
          valor_total: Number(emp.valor_total || 0),
          valor_saldo: Number(emp.valor_saldo || 0),
          numero_parcelas: Number(emp.numero_parcelas || 0),
          frequencia_pagamento: emp.frequencia_pagamento,
        });
        setClienteModal({ id: clienteId, nome: clienteNome, emprestimo_id: emprestimoId,
          emprestimo_status: emp.status, saldo_emprestimo: Number(emp.valor_saldo || 0) });
      }
      setJaRenovadoModal((sucRes.data || []).length > 0);
      setTelefoneModal((cliRes.data as any)?.telefone_celular || null);
      setClienteSuspensoModal(String((cliRes.data as any)?.status || '').toUpperCase() === 'SUSPENSO');

      const { data: parcelas, error: errP } = await supabase.from('emprestimo_parcelas').select('id, emprestimo_id, numero_parcela, valor_parcela, valor_pago, valor_saldo, valor_multa, data_vencimento, data_pagamento, status, saldo_excedente, liquidacao_id, observacoes, ordem_visita_dia').eq('emprestimo_id', emprestimoId).order('numero_parcela', { ascending: true });
      if (errP) throw errP;
      if (!parcelas || parcelas.length === 0) { setParcelasModal([]); setLoadingParcelas(false); return; }
      const ids = parcelas.map((p: any) => p.id);
      
      // Busca TODOS os pagamentos (incluindo estornados) para pMap + popup de detalhes
      const { data: pagamentos } = await supabase
        .from('pagamentos_parcelas')
        .select('id, parcela_id, operacao_id, valor_pago_atual, valor_credito_usado, valor_credito_gerado, liquidacao_id, forma_pagamento, estornado, created_at, motivo_estorno, estornado_por, data_estorno')
        .in('parcela_id', ids)
        .order('created_at', { ascending: true });
      
      // pMap: manter apenas o pagamento MAIS RECENTE não-estornado por parcela (lógica original)
      const pMap = new Map<string, { valorPago: number; creditoUsado: number; creditoGerado: number; liquidacaoId: string | null }>();
      (pagamentos || []).filter((p: any) => !p.estornado).forEach((p: any) => { 
        pMap.set(p.parcela_id, { 
          valorPago: p.valor_pago_atual || 0, 
          creditoUsado: p.valor_credito_usado || 0,
          creditoGerado: p.valor_credito_gerado || 0, 
          liquidacaoId: p.liquidacao_id 
        }); 
      });
      
      // Buscar datas das liquidações referenciadas
      const liqIds = [...new Set([
        ...parcelas.filter((p: any) => p.liquidacao_id).map((p: any) => p.liquidacao_id),
        ...(pagamentos || []).filter((p: any) => p.liquidacao_id).map((p: any) => p.liquidacao_id)
      ])].filter(Boolean);
      
      const liqDataMap = new Map<string, string>();
      if (liqIds.length > 0) {
        const { data: liqDatas } = await supabase
          .from('liquidacoes_diarias')
          .select('id, data_abertura, data_liquidacao')
          .in('id', liqIds);
        (liqDatas || []).forEach((l: any) => {
          // Prefere data_liquidacao (DATE puro), fallback para data_abertura.substring(0,10)
          const dl = l.data_liquidacao?.substring(0, 10) || l.data_abertura?.substring(0, 10);
          liqDataMap.set(l.id, dl);
        });
      }
      
      // Resolver nomes de quem estornou (lote). estornado_por = user_id.
      // Mesma fonte que a fn_estornar_pagamento usa: user_profiles.
      const estornadoPorIds = [...new Set(
        (pagamentos || [])
          .filter((p: any) => p.estornado && p.estornado_por)
          .map((p: any) => p.estornado_por)
      )].filter(Boolean);
      const nomeEstornoMap = new Map<string, string>();
      if (estornadoPorIds.length > 0) {
        const { data: perfis } = await supabase
          .from('user_profiles')
          .select('user_id, nome')
          .in('user_id', estornadoPorIds);
        (perfis || []).forEach((u: any) => nomeEstornoMap.set(u.user_id, u.nome));
      }

      // detMap: todos os pagamentos agrupados por parcela_id (para popup de detalhes)
      // Construído APÓS liqDataMap para poder resolver a data_liquidacao de cada pagamento
      const detMap = new Map<string, PagamentoDetalhe[]>();
      (pagamentos || []).forEach((p: any) => {
        const dataLiqPag = p.liquidacao_id ? (liqDataMap.get(p.liquidacao_id) || null) : null;
        const entry: PagamentoDetalhe = {
          id: p.id,   // âncora do comprovante — anexo prende no PAGAMENTO
          valor_pago_total: p.valor_pago_atual || 0,
          valor_credito_usado: p.valor_credito_usado || 0,
          valor_credito_gerado: p.valor_credito_gerado || 0,
          forma_pagamento: p.forma_pagamento || undefined,
          created_at: p.created_at,
          estornado: p.estornado || false,
          data_liquidacao: dataLiqPag,
          liquidacao_id: p.liquidacao_id || null,
          operacao_id: p.operacao_id || null,
          // Detalhes do estorno (só relevantes quando estornado = true)
          motivo_estorno: p.motivo_estorno || undefined,
          data_estorno: p.data_estorno || undefined,
          estornado_por_nome: p.estornado_por ? (nomeEstornoMap.get(p.estornado_por) || undefined) : undefined,
        };
        const arr = detMap.get(p.parcela_id) || [];
        arr.push(entry);
        detMap.set(p.parcela_id, arr);
      });
      
      // Crédito disponível = soma dos saldo_excedente reais das parcelas (não do histórico de geração)
      const creditoTotal = (parcelas || []).reduce((sum: number, p: any) => sum + (p.saldo_excedente || 0), 0);
      setCreditoDisponivel(creditoTotal);
      setParcelasModal(parcelas.map((p: any) => { 
        const pag = pMap.get(p.id); 
        const vPago = p.valor_pago || 0;
        const vSaldo = p.valor_saldo || 0;
        const creditoUsado = pag?.creditoUsado || 0;
        const creditoGerado = pag?.creditoGerado || 0;
        const liqPag = pag?.liquidacaoId || p.liquidacao_id || null;
        const dataLiquidacao = liqPag ? (liqDataMap.get(liqPag) || null) : null;
        
        // DEBUG - verificar dados de cada parcela não-paga
        if (p.status !== 'PAGO' && vPago > 0) {
          console.log(`⚠️ PARCELA ${p.numero_parcela} com pagamento parcial:`, {
            parcela_id: p.id,
            status: p.status,
            valor_parcela: p.valor_parcela,
            valor_pago_db: p.valor_pago,
            valor_pago_usado: vPago,
            valor_saldo_db: p.valor_saldo,
            valor_saldo_usado: vSaldo,
          });
        }
        
        return { 
          parcela_id: p.id, 
          numero_parcela: p.numero_parcela, 
          data_vencimento: p.data_vencimento, 
          valor_parcela: p.valor_parcela, 
          status: p.status, 
          data_pagamento: p.data_pagamento, 
          valor_multa: p.valor_multa || 0, 
          valor_pago: vPago, 
          valor_saldo: vSaldo,
          credito_usado: creditoUsado,
          credito_gerado: creditoGerado,
          saldo_excedente: p.saldo_excedente || 0,
          liquidacao_id: liqPag,
          data_liquidacao: dataLiquidacao,
          observacoes: p.observacoes || null
        }; 
      }));
      setPagamentosDetalhados(detMap);
    } catch (e) { console.error('Erro parcelas:', e); Alert.alert(t.erroGenerico, t.erroCarregarParcelas); }
    finally { setLoadingParcelas(false); }
  }, []);

  // FUNÇÃO ATUALIZADA - Busca dados completos via RPC antes de abrir modal
  /**
   * Segundo pagamento do mesmo cliente na mesma liquidação.
   *
   * O cliente pediu poder lançar mais um pagamento na aba Pagos — em geral
   * para gastar crédito numa parcela seguinte. Só é possível porque o reset é
   * POR CLIENTE e leva a liquidação inteira dele: não existe estorno parcial,
   * logo não há ordem entre operações para proteger.
   *
   * A parcela alvo é resolvida pelo banco. Reaproveitar a parcela do card
   * mandaria uma já PAGA para `fn_registrar_pagamento`, que tem guarda contra
   * isso — e seria errado de qualquer forma.
   */
  const abrirPagamentoProxima = useCallback(async (clienteInfo: { id: string; nome: string; emprestimo_id: string; saldo_emprestimo?: number; emprestimo_status?: string }) => {
    if (!liqId && !isViz) { Alert.alert(t.atencao, t.liquidacaoNecessaria); return; }
    try {
      const { data, error } = await supabase.rpc('fn_buscar_proxima_parcela_a_pagar', {
        p_emprestimo_id: clienteInfo.emprestimo_id,
      });
      if (error) throw error;
      const prox = Array.isArray(data) ? data[0] : data;
      if (!prox?.parcela_id) {
        Alert.alert(
          t.atencao,
          lang === 'es'
            ? 'Este préstamo no tiene cuotas abiertas.'
            : 'Este empréstimo não tem parcelas em aberto.',
        );
        return;
      }
      abrirPagamento({
        parcela_id: prox.parcela_id,
        numero_parcela: prox.numero_parcela,
        data_vencimento: prox.data_vencimento,
        valor_parcela: prox.valor_parcela,
        status: prox.status,
        data_pagamento: null,
        valor_multa: prox.valor_multa || 0,
        valor_pago: prox.valor_pago || 0,
        valor_saldo: prox.valor_saldo || prox.valor_parcela,
      } as ParcelaModal, clienteInfo);
    } catch (e: any) {
      console.error('❌ Próxima parcela para novo pagamento:', e);
      Alert.alert(t.erroGenerico, mensagemErro(e));
    }
    // `abrirPagamento` é estável (useCallback abaixo); as demais são setters e
    // valores da própria tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liqId, isViz, lang, t]);

  const abrirPagamento = useCallback(async (parcela: ParcelaModal, clienteInfo?: { id: string; nome: string; emprestimo_id: string; saldo_emprestimo?: number; emprestimo_status?: string }) => {
    if (!liqId && !isViz) { Alert.alert(t.atencao, t.liquidacaoNecessaria); return; }    
    // Atualizar clienteModal se info do cliente foi passada (evita dados stale do cliente anterior)
    if (clienteInfo) {
      setClienteModal({ 
        id: clienteInfo.id, nome: clienteInfo.nome, emprestimo_id: clienteInfo.emprestimo_id, 
        saldo_emprestimo: clienteInfo.saldo_emprestimo, emprestimo_status: clienteInfo.emprestimo_status 
      });
    }
    
    setParcelaPagamento(parcela);
    setDadosPagamento(null);
    setQuitacaoInfo(null);
    setLoadingDadosPagamento(true);
    setUsarCredito(false);
    setFormaPagamento('DINHEIRO');
    setEmprestimoInfoPag(null);
    setPagamentosParciaisPag([]);
    setModoPagamento('parcela');
    setMenuPagamentoVisible(true);   // ⭐ abre o MENU (5 opções), não o modal direto
    // GPS já roda em background via watchPosition, mas força refresh rápido
    if (gpsStatus !== 'ok') carregarGPS();
    
    try {
      const { data, error } = await supabase.rpc('fn_consultar_parcela_para_pagamento', { p_parcela_id: parcela.parcela_id });
      if (error) throw error;
      
      const dados = Array.isArray(data) ? data[0] : data;
      if (dados) {
        setDadosPagamento(dados);
        // Fluxo de 2 passos: campo sempre pré-preenchido com o VALOR CHEIO da parcela
        setValorPagamento(parcela.valor_parcela.toFixed(2).replace('.', ','));
      } else {
        setValorPagamento(parcela.valor_parcela.toFixed(2).replace('.', ','));
      }

      // ⭐ Dados extras (cenário do passo 2 + faixa de "parcialmente paga")
      const empId = clienteInfo?.emprestimo_id || (dados && dados.emprestimo_id);
      // A terceira consulta entra no Promise.all QUE JA EXISTE: em paralelo,
      // nao custa espera nenhuma. E e um empréstimo só — no máximo 34 parcelas
      // na base inteira.
      const [empRes, pagsRes, parcRes] = await Promise.all([
        empId
          ? supabase.from('emprestimos').select('valor_total, total_pago').eq('id', empId).single()
          : Promise.resolve({ data: null } as any),
        supabase.from('pagamentos_parcelas')
          .select('valor_pago_atual, liquidacao_id, created_at')
          .eq('parcela_id', parcela.parcela_id)
          .eq('estornado', false)
          .order('created_at', { ascending: true }),
        empId
          ? supabase.from('emprestimo_parcelas')
              .select('status, valor_saldo, saldo_excedente')
              .eq('emprestimo_id', empId)
          : Promise.resolve({ data: null } as any),
      ]);

      // A conta da quitação, repetindo `fn_quitar_emprestimo` ao pé da letra:
      // bruto das parcelas ABERTAS, crédito só onde `saldo_excedente > 0`,
      // e o dinheiro é a diferença com `LEAST`.
      if (parcRes?.data) {
        const ABERTAS = ['PENDENTE', 'PARCIAL', 'VENCIDO'];
        const linhas = parcRes.data as any[];
        const bruto = linhas
          .filter(p => ABERTAS.includes(p.status))
          .reduce((acc, p) => acc + Number(p.valor_saldo || 0), 0);
        const credito = linhas
          .filter(p => Number(p.saldo_excedente || 0) > 0)
          .reduce((acc, p) => acc + Number(p.saldo_excedente || 0), 0);
        const aUsar = Math.min(credito, bruto);
        setQuitacaoInfo({ bruto, credito, dinheiro: bruto - aUsar });
      }
      if (empRes?.data) {
        setEmprestimoInfoPag({
          valor_total: Number(empRes.data.valor_total || 0),
          total_pago: Number(empRes.data.total_pago || 0),
        });
      }
      const pags = (pagsRes?.data || []).filter((p: any) => Number(p.valor_pago_atual) > 0);
      if (pags.length > 0) {
        // Datas das liquidações dos pagamentos parciais
        const liqIds = [...new Set(pags.map((p: any) => p.liquidacao_id).filter(Boolean))];
        let liqDatas = new Map<string, string>();
        if (liqIds.length > 0) {
          const { data: liqs } = await supabase.from('liquidacoes_diarias').select('id, data_liquidacao').in('id', liqIds);
          (liqs || []).forEach((l: any) => liqDatas.set(l.id, l.data_liquidacao));
        }
        setPagamentosParciaisPag(pags.map((p: any) => ({
          valor: Number(p.valor_pago_atual),
          dataLiq: p.liquidacao_id ? (liqDatas.get(p.liquidacao_id) || null) : (p.created_at ? String(p.created_at).slice(0, 10) : null),
        })));
      } else if (dados && Number(dados.valor_pago) > 0) {
        // Parcela tem valor pago mas sem registros individuais (ex.: parcial da migração)
        setPagamentosParciaisPag([{ valor: Number(dados.valor_pago), dataLiq: null }]);
      }
    } catch (e) {
      console.error('Erro ao consultar parcela:', e);
      setValorPagamento(parcela.valor_parcela.toFixed(2).replace('.', ','));
    } finally {
      setLoadingDadosPagamento(false);
    }
  }, [liqId, isViz, t, carregarGPS]);

  // Pagar cliente da aba "Todos": busca a próxima parcela em aberto e abre o menu
  const pagarClienteTodos = useCallback(async (cliente: any, emprestimo: any) => {
    if (!liqId) { Alert.alert(t.atencao, t.liquidacaoNecessaria); return; }
    // Suspenso fica só para consulta (Julio, 30/11/2026). O card já esconde o
    // Pagar; isto é a reserva, e o banco também recusa.
    if (String(cliente?.status || '').toUpperCase() === 'SUSPENSO') {
      Alert.alert(t.atencao, lang === 'es'
        ? 'Cliente suspendido: no se pueden registrar pagos.'
        : 'Cliente suspenso: não é possível registrar pagamento.');
      return;
    }
    try {
      // Primeira parcela em aberto (mais antiga não paga) do empréstimo
      const { data, error } = await supabase
        .from('emprestimo_parcelas')
        .select('id, numero_parcela, valor_parcela, valor_pago, valor_saldo, valor_multa, status, data_vencimento, data_pagamento, saldo_excedente, liquidacao_id')
        .eq('emprestimo_id', emprestimo.id)
        .in('status', ['PENDENTE', 'PARCIAL', 'VENCIDO'])
        .order('numero_parcela', { ascending: true })
        .limit(1);
      if (error) throw error;
      const p = (data || [])[0];
      if (!p) { Alert.alert(t.atencao, t.semParcelaEmAberto || 'Sem parcela em aberto'); return; }
      const parcela: any = {
        parcela_id: p.id,
        numero_parcela: p.numero_parcela,
        valor_parcela: Number(p.valor_parcela || 0),
        valor_pago: Number(p.valor_pago || 0),
        valor_saldo: Number(p.valor_saldo ?? p.valor_parcela),
        valor_multa: Number(p.valor_multa || 0),
        status: p.status,
        data_vencimento: p.data_vencimento,
        data_pagamento: p.data_pagamento,
        saldo_excedente: Number(p.saldo_excedente || 0),
        liquidacao_id: p.liquidacao_id,
      };
      abrirPagamento(parcela, {
        id: cliente.id,
        nome: cliente.nome,
        emprestimo_id: emprestimo.id,
        saldo_emprestimo: Number(emprestimo.valor_saldo ?? emprestimo.saldo_emprestimo ?? 0),
        emprestimo_status: emprestimo.status,
      });
    } catch (e: any) {
      Alert.alert(t.erroGenerico, mensagemErro(e, 'Erro ao abrir pagamento'));
    }
  }, [liqId, t, lang, abrirPagamento]);
  // AÇÕES DO MENU DE PAGAMENTO (5 opções)
  // ═══════════════════════════════════════════════════════════════════

  /**
   * Recarrega o dia e PODE SER AGUARDADO.
   *
   * O recarregar é a metade caruda da operação: medido em 15/10/2026,
   * `fn_registrar_pagamento` leva 242 ms de média e
   * `fn_liquidacao_dia_completa` leva 553 ms — ou seja, depois de a RPC do
   * pagamento responder ainda falta mais da metade do trabalho.
   *
   * Antes, cada caminho chamava `loadLiq()` sem `await` e o `finally`
   * soltava `processando` em seguida. A tela voltava a aceitar toque com a
   * lista ainda velha, e era essa janela que deixava o vendedor apertar
   * "pagar" de novo no cliente que acabou de pagar.
   *
   * O erro do recarregar é ENGOLIDO de propósito: o pagamento já foi
   * gravado pelo servidor. Deixar a exceção subir cairia no `catch` do
   * pagamento e mostraria "erro no pagamento" para uma cobrança que
   * entrou — mentira pior que lista velha.
   */
  // E a aba Todos: sem isto ela seguia com o saldo velho e o Pagar de quem
  // acabou de quitar (Julio, 17/12/2026). Só "Pagar várias" e o estorno a
  // atualizavam.
  const recarregarAguardando = useCallback(async (emprestimoId?: string) => {
    try {
      await Promise.all([
        loadLiq(),
        emprestimoId ? atualizarSaldoLocalTodos(emprestimoId) : Promise.resolve(),
      ]);
    } catch (e) {
      console.warn('⚠️ Pagamento gravado, mas o recarregar do dia falhou:', e);
    }
  }, [loadLiq, atualizarSaldoLocalTodos]);

  // Registra pagamento com valores EXPLÍCITOS (usado pelos popups do menu,
  // sem depender do state do input). valorEspecie = dinheiro, valorCredito = crédito.
  const registrarPagamentoDireto = useCallback(async (valorEspecie: number, valorCredito: number) => {
    if (!parcelaPagamento || processando) return;
    setProcessando(true);
    try {
      const { data, error } = await supabase.rpc('fn_registrar_pagamento', {
        p_parcela_id: parcelaPagamento.parcela_id,
        p_valor_pagamento: valorEspecie,
        p_valor_credito: valorCredito,
        p_forma_pagamento: 'DINHEIRO',
        p_observacoes: null,
        p_latitude: coords?.lat || null,
        p_longitude: coords?.lng || null,
        p_precisao_gps: coords?.acc || null,
        p_liquidacao_id: liqId || null,
        p_user_id: vendedor?.user_id || null,
      });
      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (res?.sucesso) {
        // O comprovante é montado ANTES de limpar o estado: as linhas abaixo
        // zeram `parcelaPagamento` e `clienteModal` continua, mas depender da
        // ordem dos setters para ler dados do pagamento é o tipo de coisa que
        // quebra no próximo refactor.
        if (configVendedor?.imprimir_compartilhar_recibo && clienteModal?.emprestimo_id && vendedor) {
          setReciboDados({
            clienteNome: clienteModal.nome,
            emprestimoId: clienteModal.emprestimo_id,
            numeroParcela: parcelaPagamento.numero_parcela,
            valorEspecie,
            valorCredito,
            // Data da LIQUIDAÇÃO, nunca o relógio do aparelho: o vendedor que
            // recupera um dia atrasado entrega comprovante daquele dia.
            dataOperacional: dataOperacionalTela,
            vendedorId: vendedor.id,
            vendedorNome: vendedor.nome,
            empresaId: vendedor.empresa_id,
          });
        }

        setModalPagamentoVisible(false);
        setMenuPagamentoVisible(false);
        setParcelaPagamento(null);
        setDadosPagamento(null);
        setUsarCredito(false);
        await recarregarAguardando(clienteModal?.emprestimo_id);
      } else {
        // Recusa da regra de negócio: a RPC respondeu e disse não. É o caso que
        // nenhuma tabela registra — não há pagamento para ter `user_id`.
        registrarAcao('PAGAMENTO_FALHOU', {
          vendedorId: vendedor?.id || '',
          registroId: parcelaPagamento.parcela_id,
          detalhe: res?.mensagem || 'recusado sem mensagem',
          dados: { valorEspecie, valorCredito, liquidacao_id: liqId },
        });
        Alert.alert(t.erroGenerico, res?.mensagem || 'Erro no pagamento');
      }
    } catch (e: any) {
      registrarAcao('PAGAMENTO_FALHOU', {
        vendedorId: vendedor?.id || '',
        registroId: parcelaPagamento.parcela_id,
        detalhe: e?.message || 'erro sem mensagem',
        dados: { valorEspecie, valorCredito, liquidacao_id: liqId, code: e?.code || null },
      });
      Alert.alert(t.erroGenerico, mensagemErro(e, 'Erro no pagamento'));
    } finally {
      setProcessando(false);
    }
  }, [parcelaPagamento, processando, coords, liqId, clienteModal, t, configVendedor, vendedor, dataOperacionalTela, recarregarAguardando]);

  // Chama a RPC de crédito em cascata (declarada antes das ações que a usam)
  const usarCreditoCascata = useCallback(async () => {
    if (!parcelaPagamento || processando) return;
    setProcessando(true);
    try {
      const { data, error } = await supabase.rpc('fn_usar_credito_cascata', {
        p_parcela_id: parcelaPagamento.parcela_id,
        p_liquidacao_id: liqId || null,
        p_user_id: vendedor?.user_id || null,
      });
      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (res?.sucesso) {
        setModalPagamentoVisible(false);
        setMenuPagamentoVisible(false);
        setParcelaPagamento(null);
        setDadosPagamento(null);
        Alert.alert(t.sucesso || 'Sucesso', res.mensagem || 'Crédito aplicado');
        await recarregarAguardando(clienteModal?.emprestimo_id);
      } else {
        Alert.alert(t.erroGenerico, res?.mensagem || 'Erro ao usar crédito');
      }
    } catch (e: any) {
      Alert.alert(t.erroGenerico, mensagemErro(e, 'Erro ao usar crédito'));
    } finally {
      setProcessando(false);
    }
  }, [parcelaPagamento, processando, liqId, clienteModal, t, recarregarAguardando]);

  // 1) Pagar 1 parcela — valor cheio, popup de confirmação
  // O menu manda dinheiro E crédito. O crédito é o complemento quando o
  // dinheiro disponível não cobre a parcela inteira — sem ele a parcela ficava
  // PARCIAL com o crédito intacto (caso Maichel: $29 numa parcela de $36).
  //
  // O cenario e a confirmacao ficam DENTRO da folha (ver MenuPagamento): o
  // toque no botao grava. Nao ha mais um segundo dialogo repetindo os mesmos
  // numeros, e a folha so fecha quando `fn_registrar_pagamento` responde.
  const acaoPagarValor = useCallback((valorEspecie: number, valorCredito: number = 0) => {
    if (!parcelaPagamento) return;
    registrarPagamentoDireto(valorEspecie, valorCredito);
  }, [parcelaPagamento, registrarPagamentoDireto]);

  // 2) Valor livre — abre o modal com campo editável
  const acaoValorLivre = useCallback(() => {
    if (!parcelaPagamento) return;
    setMenuPagamentoVisible(false);
    setValorLivreVisible(true);
  }, [parcelaPagamento]);

  // Confirma o valor livre (espécie na parcela atual)
  const handleValorLivreConfirmar = useCallback((valorEspecie: number) => {
    setValorLivreVisible(false);
    registrarPagamentoDireto(valorEspecie, 0);
  }, [registrarPagamentoDireto]);

  // 3) Usar crédito — cascata (fn_usar_credito_cascata), popup de confirmação
  const acaoUsarCredito = useCallback(() => {
    if (!parcelaPagamento) return;
    const credito = Number(dadosPagamento?.credito_disponivel || 0);
    if (credito <= 0) { Alert.alert(t.atencao, t.semCredito || 'Não há crédito disponível'); return; }
    setMenuPagamentoVisible(false);
    setConfirmModal({
      visible: true,
      titulo: t.usarCredito || 'Usar crédito',
      mensagem: `${fmt(credito)} ${t.seraAplicadoCascata || 'será aplicado nas próximas parcelas (quita as que cobrir).'}`,
      corConfirmar: '#4F46E5',
      onConfirmar: () => { setConfirmModal(cc => ({ ...cc, visible: false })); usarCreditoCascata(); },
    });
  }, [parcelaPagamento, dadosPagamento, t, usarCreditoCascata]);

  // 4) Pagar mais de 1 — abre a lista de parcelas (seleção múltipla)
  const acaoPagarMultiplas = useCallback(async () => {
    if (!clienteModal) return;
    setMenuPagamentoVisible(false);
    setLoadingMultiplas(true);
    setMultiplasVisible(true);
    try {
      // Buscar todas as parcelas do empréstimo (para calcular a cascata do crédito)
      const { data, error } = await supabase
        .from('emprestimo_parcelas')
        .select('id, numero_parcela, data_vencimento, valor_parcela, valor_pago, valor_saldo, status, data_pagamento')
        .eq('emprestimo_id', clienteModal.emprestimo_id)
        .order('numero_parcela', { ascending: true });
      if (error) throw error;
      setMultiplasParcelas((data || []).map((p: any) => ({
        parcela_id: p.id,
        numero_parcela: p.numero_parcela,
        data_vencimento: p.data_vencimento,
        valor_parcela: Number(p.valor_parcela || 0),
        valor_pago: Number(p.valor_pago || 0),
        valor_saldo: Number(p.valor_saldo ?? p.valor_parcela),
        status: p.status,
        data_pagamento: p.data_pagamento ?? null,
        valor_multa: 0,
      })));
    } catch (e: any) {
      Alert.alert(t.erroGenerico, mensagemErro(e, 'Erro ao carregar parcelas'));
      setMultiplasVisible(false);
    } finally {
      setLoadingMultiplas(false);
    }
  }, [clienteModal, t]);

  // Confirma o pagamento de múltiplas parcelas (loop fn_registrar_pagamento nas selecionadas)
  const handleMultiplasConfirmar = useCallback(async (itens: any[], totalEspecie: number) => {
    if (processando || !itens || itens.length === 0) return;
    setProcessando(true);
    try {
      // Ordena por numero_parcela (frente pra trás)
      const ordenadas = [...itens].sort((a, b) => a.parcela.numero_parcela - b.parcela.numero_parcela);
      let erros = 0;
      for (let i = 0; i < ordenadas.length; i++) {
        const it = ordenadas[i];
        const p = it.parcela;
        // valorEspecie = quanto pagar em dinheiro nesta parcela (já descontado crédito).
        // credito = quanto de crédito cobre esta parcela (zona 'credito' ou 'fronteira').
        const valorEspecie = Number(it.valorEspecie || 0);
        const valorCredito = Number(it.credito || 0);
        // Se não há nada a pagar (nem espécie nem crédito), pula
        if (valorEspecie <= 0 && valorCredito <= 0) continue;
        const { data, error } = await supabase.rpc('fn_registrar_pagamento', {
          p_parcela_id: p.parcela_id,
          p_valor_pagamento: valorEspecie,
          p_valor_credito: valorCredito,
          p_forma_pagamento: 'DINHEIRO',
          p_observacoes: `[LOTE ${i + 1}/${ordenadas.length}]`,
          p_latitude: coords?.lat || null,
          p_longitude: coords?.lng || null,
          p_precisao_gps: coords?.acc || null,
          p_liquidacao_id: liqId || null,
          p_user_id: vendedor?.user_id || null,
        });
        const res = Array.isArray(data) ? data?.[0] : data;
        if (error || !res?.sucesso) { erros++; console.error('Erro parcela', p.numero_parcela, error || res?.mensagem); }
      }
      setMultiplasVisible(false);
      setParcelaPagamento(null);
      setDadosPagamento(null);
      if (erros > 0) Alert.alert(t.atencao, `${ordenadas.length - erros} de ${ordenadas.length} parcelas pagas.`);
      await recarregarAguardando(clienteModal?.emprestimo_id);
    } catch (e: any) {
      Alert.alert(t.erroGenerico, mensagemErro(e, 'Erro no pagamento múltiplo'));
    } finally {
      setProcessando(false);
    }
  }, [processando, coords, liqId, clienteModal, vendedor, t, recarregarAguardando]);

  // 5) Quitar empréstimo — valor = saldo total, popup de confirmação
  //
  // clienteModal.saldo_emprestimo (emprestimos.valor_saldo) já vem LÍQUIDO do
  // crédito acumulado — é mantido pelo trigger atualizar_saldo_emprestimo(),
  // que soma o saldo pendente das parcelas e já desconta o saldo_excedente
  // (crédito) existente. Por isso o valor a cobrar em espécie é o próprio
  // saldo, sem subtrair credito_disponivel de novo (isso descontava o
  // crédito duas vezes e deixava exatamente esse valor em aberto após a
  // "quitação" — bug relatado pelo cliente Talles Alan Pineiros, rota
  // Barcelona). O crédito antigo continua no pool e é consumido pela própria
  // fn_registrar_pagamento na cascata de auto-quitação das demais parcelas.
  // Chama fn_quitar_emprestimo, que distribui dinheiro + crédito por TODAS as
  // parcelas abertas. Antes isto mandava o saldo inteiro numa parcela só via
  // fn_registrar_pagamento: a parcela ficava PARCIAL, as demais seguiam
  // abertas e o empréstimo era dado como quitado. É também o caminho que a
  // web já usa — as duas pontas passam a quitar igual.
  const quitarEmprestimoRpc = useCallback(async (dinheiro: number) => {
    if (!clienteModal?.emprestimo_id || processando) return;
    setProcessando(true);
    try {
      const { data, error } = await supabase.rpc('fn_quitar_emprestimo', {
        p_emprestimo_id: clienteModal.emprestimo_id,
        p_valor_pagamento: dinheiro,
        p_forma_pagamento: 'DINHEIRO',
        p_observacoes: null,
        p_latitude: coords?.lat || null,
        p_longitude: coords?.lng || null,
        p_precisao_gps: coords?.acc || null,
        p_liquidacao_id: liqId || null,
        p_user_id: vendedor?.user_id || null,
      });
      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      if (res?.sucesso) {
        setModalPagamentoVisible(false);
        setMenuPagamentoVisible(false);
        setParcelaPagamento(null);
        setDadosPagamento(null);
        showAlert(t.sucesso || 'Sucesso', res.mensagem || 'Empréstimo quitado');
        await recarregarAguardando(clienteModal?.emprestimo_id);
      } else {
        showAlert(t.erroGenerico, res?.mensagem || 'Erro ao quitar');
      }
    } catch (e: any) {
      showAlert(t.erroGenerico, mensagemErro(e, 'Erro ao quitar'));
    } finally {
      setProcessando(false);
    }
  }, [clienteModal, processando, coords, liqId, t, recarregarAguardando]);

  const acaoQuitarEmprestimo = useCallback(() => {
    if (!parcelaPagamento || !clienteModal) return;
    // `quitacaoInfo` é a conta da própria função, lida das parcelas. Sem ela
    // (consulta falhou), cai na derivação antiga: `valor_saldo` já vem líquido
    // de crédito, e acerta em 2.579 dos 2.603 quitáveis — erra por centavos
    // nos 24 em que a coluna diverge da soma das parcelas.
    const dinheiro = quitacaoInfo
      ? quitacaoInfo.dinheiro
      : Number(clienteModal.saldo_emprestimo || 0);
    const credito = quitacaoInfo
      ? quitacaoInfo.credito
      : Number(dadosPagamento?.credito_disponivel || 0);
    if (dinheiro <= 0 && credito <= 0) { Alert.alert(t.atencao, t.semSaldoQuitar || 'Empréstimo já está quitado'); return; }
    setMenuPagamentoVisible(false);

    // Detalhamento da quitação.
    //
    // Uma linha só ("$ 360,00 Dinheiro + $ 120,00 crédito") não explicava de
    // onde vinha o valor, e o vendedor ficava sem saber por que o dinheiro
    // pedido era menor que o saldo que ele via na tela. Agora a conta aparece
    // inteira: parcelas em aberto, crédito que abate, dinheiro a receber.
    //
    // `saldo_emprestimo` já vem LÍQUIDO de crédito (ver nota em
    // quitarEmprestimoRpc), então o bruto é dinheiro + crédito.
    // Com `quitacaoInfo` o bruto é a SOMA DAS PARCELAS, de verdade. Sem ela,
    // `dinheiro + credito` — que erra quando o crédito passa da dívida, caso
    // em que a função recusa de qualquer forma.
    const bruto = quitacaoInfo ? quitacaoInfo.bruto : dinheiro + credito;
    const es = lang === 'es';
    // Rota sem crédito à vista: só o dinheiro a receber. A conta é a mesma;
    // o que some é a decomposição.
    const detalhes: LinhaConfirm[] = trabalhaCredito
      ? [{ rotulo: t.parcelasAbertoLbl, valor: fmt(bruto) }]
      : [];
    if (credito > 0 && trabalhaCredito) {
      detalhes.push({
        rotulo: t.creditoClienteLbl,
        valor: `− ${fmt(credito)}`,
        abate: true,
      });
    }
    detalhes.push({
      rotulo: t.aReceberLbl,
      valor: fmt(dinheiro),
      total: true,
    });

    // Crédito maior que a dívida: fn_quitar_emprestimo recusa, porque quitar
    // aqui destruiria a diferença. Avisa antes em vez de deixar o vendedor
    // bater no erro depois de confirmar.
    //
    // ⚠ ATÉ 08/11/2026 ESTE AVISO NUNCA DISPARAVA: `bruto` vinha de
    // `dinheiro + credito`, então `credito − bruto = −dinheiro`, que nunca
    // passa de 0,01. Agora que o bruto é a soma real das parcelas, a condição
    // é a mesma que a função usa e o aviso funciona.
    //
    // Sem `quitacaoInfo` ele volta a ser inerte — e aí quem recusa é a função,
    // depois do clique, que é o comportamento antigo e não uma regressão.
    const sobra = credito - bruto;
    const aviso = sobra > 0.01
      ? (es
          ? `El crédito del cliente (${fmt(credito)}) supera las cuotas en abierto. Resuelva el excedente de ${fmt(sobra)} antes de liquidar.`
          : `O crédito do cliente (${fmt(credito)}) é maior que as parcelas em aberto. Resolva a sobra de ${fmt(sobra)} antes de quitar.`)
      : undefined;

    setConfirmModal({
      visible: true,
      titulo: t.quitarEmprestimo || 'Quitar empréstimo',
      mensagem: '',
      detalhes,
      aviso,
      corConfirmar: '#10B981',
      onConfirmar: () => {
        setConfirmModal(cc => ({ ...cc, visible: false }));
        quitarEmprestimoRpc(dinheiro);
      },
    });
  }, [parcelaPagamento, clienteModal, dadosPagamento, quitacaoInfo, t, lang, quitarEmprestimoRpc, trabalhaCredito]);

  // Chama a RPC de crédito em cascata
  // Função para ir para próxima parcela pendente
  const irParaProximaParcela = useCallback(async () => {
    if (!clienteModal) {
      Alert.alert(t.erroGenerico, t.dadosClienteIndisponiveis);
      return;
    }
    
    console.log('🔄 irParaProximaParcela - buscando para emprestimo:', clienteModal.emprestimo_id);
    setLoadingDadosPagamento(true);
    
    try {
      const { data, error } = await supabase.rpc('fn_buscar_proxima_parcela_a_pagar', { p_emprestimo_id: clienteModal.emprestimo_id });
      console.log('📦 Resposta fn_buscar_proxima_parcela_a_pagar:', { data, error });
      
      if (error) throw error;
      const proxima = Array.isArray(data) ? data[0] : data;
      console.log('📦 Próxima parcela:', proxima);
      
      if (proxima && proxima.parcela_id) {
        // A function retorna valor_saldo (não valor_saldo_parcela)
        const valorSaldo = proxima.valor_saldo || proxima.valor_parcela;
        console.log('💰 Valor saldo da parcela:', valorSaldo);
        
        const novaParcela: ParcelaModal = {
          parcela_id: proxima.parcela_id, 
          numero_parcela: proxima.numero_parcela,
          data_vencimento: proxima.data_vencimento, 
          valor_parcela: proxima.valor_parcela,
          status: proxima.status, 
          data_pagamento: null, 
          valor_multa: proxima.valor_multa || 0,
          valor_pago: proxima.valor_pago || 0,
        };
        
        console.log('📝 Nova parcela a exibir:', novaParcela);
        setParcelaPagamento(novaParcela);
        
        // Busca dados completos via fn_consultar_parcela_para_pagamento
        const { data: dadosNova, error: errConsulta } = await supabase.rpc('fn_consultar_parcela_para_pagamento', { p_parcela_id: proxima.parcela_id });
        console.log('📋 Resposta fn_consultar_parcela_para_pagamento:', { dadosNova, errConsulta });
        
        const dados = Array.isArray(dadosNova) ? dadosNova[0] : dadosNova;
        console.log('📋 Dados processados:', dados);
        
        if (dados) {
          setDadosPagamento(dados);
          // Última parcela: valor calculado (saldos anteriores, créditos, pagamentos parciais)
          // Demais parcelas: sempre o valor fixo da parcela
          const isUltimaParcela = dados.numero_parcela === dados.total_parcelas;
          if (isUltimaParcela) {
            const valorAPagar = dados.valor_saldo_parcela || valorSaldo;
            setValorPagamento(valorAPagar.toFixed(2).replace('.', ','));
          } else {
            setValorPagamento(proxima.valor_parcela.toFixed(2).replace('.', ','));
          }
          console.log('✅ Modal atualizado! Parcela:', dados.numero_parcela, '/', dados.total_parcelas, 'Valor:', isUltimaParcela ? (dados.valor_saldo_parcela || valorSaldo) : proxima.valor_parcela);
        } else {
          // Fallback se fn_consultar não retornar dados
          setValorPagamento(valorSaldo.toFixed(2).replace('.', ','));
          console.log('⚠️ Usando fallback - Valor:', valorSaldo);
        }
      } else {
        console.log('⚠️ Nenhuma parcela pendente encontrada');
        Alert.alert(t.aviso, proxima?.mensagem_status || t.nenhumaParcela);
      }
    } catch (e: any) { 
      console.error('❌ Erro ao buscar próxima parcela:', e); 
      Alert.alert(t.erroGenerico, mensagemErro(e, t.erroBuscarParcela));
    }
    finally { setLoadingDadosPagamento(false); }
  }, [clienteModal]);

  // FUNÇÃO ATUALIZADA - Registra pagamento com suporte a crédito
  const registrarPagamento = useCallback(async () => {
    if (!parcelaPagamento || processando) return;
    if (dadosPagamento && !dadosPagamento.permite_pagamento) {
      Alert.alert(t.atencao, dadosPagamento.mensagem_bloqueio || t.pagamentoNaoPermitido);
      return;
    }
    const valorNum = parseFloat(valorPagamento.replace(',', '.'));
    if (isNaN(valorNum) || valorNum < 0) { showAlert(t.erroGenerico, t.valorInvalido); return; }
    
    // Calcula crédito a usar: no máximo o disponível, mas limitado ao saldo da parcela
    let valorCredito = 0;
    if (usarCredito && dadosPagamento?.credito_disponivel > 0) {
      const valorSaldoParcela = dadosPagamento.valor_saldo_parcela || parcelaPagamento.valor_parcela;
      valorCredito = Math.min(dadosPagamento.credito_disponivel, valorSaldoParcela);
    }
    
    // Validação: pelo menos um valor deve ser informado (dinheiro OU crédito)
    if (valorNum === 0 && valorCredito === 0) {
      showAlert(t.erroGenerico, t.informeValor);
      return;
    }
    
    // ⭐ Verificar se este pagamento vai quitar o empréstimo
    const saldoEmp = clienteModal?.saldo_emprestimo ?? 0;
    const totalPagando = valorNum + valorCredito;
    const vaiQuitar = saldoEmp > 0 && totalPagando >= saldoEmp;
    
    const executarPagamento = async () => {
      setProcessando(true);
      try {
        const { data, error } = await supabase.rpc('fn_registrar_pagamento', { 
          p_parcela_id: parcelaPagamento.parcela_id, 
          p_valor_pagamento: valorNum, 
          p_valor_credito: valorCredito, 
          p_forma_pagamento: formaPagamento, 
          p_observacoes: null, 
          p_latitude: coords?.lat || null, 
          p_longitude: coords?.lng || null, 
          p_precisao_gps: coords?.acc || null, 
          p_liquidacao_id: liqId || null,
          p_user_id: vendedor?.user_id || null
        });
        if (error) throw error;
        const res = Array.isArray(data) ? data[0] : data;
        if (res?.sucesso) {
          setModalPagamentoVisible(false);
          setModalParcelasVisible(false);
          setParcelaPagamento(null);
          setDadosPagamento(null);
          setUsarCredito(false);

          // ⭐ Atualização otimista: marcar parcela como paga imediatamente no estado local
          const parcelaId = parcelaPagamento.parcela_id;
          const clienteId = clienteModal?.id || '';
          setPagasSet(prev => { const s = new Set(prev); s.add(parcelaId); return s; });
          setClientesPagosNaLiq(prev => { const s = new Set(prev); s.add(clienteId); return s; });
          setPagMap(prev => {
            const m = new Map(prev);
            m.set(parcelaId, {
              parcela_id: parcelaId,
              cliente_id: clienteId,
              valor_pago_atual: parseFloat(valorPagamento.replace(',', '.')) || 0,
              valor_credito_gerado: 0,
              valor_parcela: dadosPagamento?.valor_parcela || parcelaPagamento.valor_parcela,
              data_pagamento: new Date().toISOString(),
              created_at: new Date().toISOString(),
              liquidacao_id: liqId || '',
            });
            return m;
          });

          setClienteModal(null);
          showAlert(t.sucessoGenerico || 'Sucesso', res.mensagem || t.sucesso);

          // Era `setTimeout(() => loadLiq(), 500)`, "sem bloquear UI". Os 500
          // ms de espera somavam-se à janela em que a tela aceitava toque com
          // a lista velha — exatamente o atraso que se queria esconder.
          await recarregarAguardando(clienteModal?.emprestimo_id);
        } else { showAlert(t.erroGenerico, res?.mensagem || t.erro); }
      } catch (e: any) { console.error('Erro pagamento:', e); showAlert(t.erroGenerico, mensagemErro(e, t.erro)); }
      finally { setProcessando(false); }
    };
    
    // Se vai quitar, pedir confirmação
    if (vaiQuitar) {
      // Sem chave de traducao aqui de proposito: a mensagem carrega os
      // valores (`saldoEmp`, `totalPagando`), e uma string estatica os perderia.
      const msgQuitar = 
        `Este pagamento irá QUITAR o empréstimo.\n\nSaldo: ${fmt(saldoEmp)}\nPagando: ${fmt(totalPagando)}\n\nTodas as parcelas restantes serão marcadas como pagas.\n\nEsta ação é irreversível.`;
      
      if (Platform.OS === 'web') {
        if (window.confirm(msgQuitar)) executarPagamento();
      } else {
        Alert.alert(
          t.atencaoQuitacao || 'Quitação de Empréstimo',
          msgQuitar,
          [
            { text: t.cancelar || 'Cancelar', style: 'cancel' },
            { text: t.confirmarQuitar || 'Sim, Quitar', style: 'destructive', onPress: executarPagamento }
          ]
        );
      }
    } else {
      executarPagamento();
    }
  }, [parcelaPagamento, dadosPagamento, valorPagamento, usarCredito, formaPagamento, coords, liqId, t, clienteModal, abrirParcelas, recarregarAguardando, processando]);

  // ═══════════════════════════════════════════════════════════════════
  // PAGAMENTO MÚLTIPLO DE PARCELAS
  // ═══════════════════════════════════════════════════════════════════
  const handlePagarMultiplo = useCallback(async (
    parcelas: ParcelaModal[], 
    totalValor: number, 
    creditoUsado: number
  ) => {
    if (processando || parcelas.length === 0 || !liqId || !clienteModal) return;

    const msgConfirm = lang === 'es'
      ? `¿Pagar ${parcelas.length} cuotas por $ ${fmt(totalValor)}?${creditoUsado > 0 ? `\nCrédito: $ ${fmt(creditoUsado)}` : ''}`
      : `Pagar ${parcelas.length} parcelas por $ ${fmt(totalValor)}?${creditoUsado > 0 ? `\nCrédito: $ ${fmt(creditoUsado)}` : ''}`;

    const executar = async () => {
      setProcessando(true);
      setModalParcelasVisible(false);
      let sucessos = 0;
      let erroMsg = '';
      const ultimaIdx = parcelas.length - 1;

      for (let i = 0; i < parcelas.length; i++) {
        const p = parcelas[i];
        const isUltima = i === ultimaIdx;
        const valorPago = p.valor_pago || 0;
        const saldoParcela = (valorPago > 0 && p.status !== 'PAGO')
          ? (p.valor_saldo ?? (p.valor_parcela - valorPago))
          : p.valor_parcela;

        // Crédito só na última parcela
        const credito = isUltima ? creditoUsado : 0;
        // Valor em dinheiro = saldo da parcela - crédito aplicado
        const valorDinheiro = Math.max(0, saldoParcela - credito);

        try {
          const { data, error } = await supabase.rpc('fn_registrar_pagamento', {
            p_parcela_id: p.parcela_id,
            p_valor_pagamento: valorDinheiro,
            p_valor_credito: credito,
            p_forma_pagamento: 'DINHEIRO',
            p_observacoes: parcelas.length > 1 ? `[LOTE ${i + 1}/${parcelas.length}]` : null,
            p_latitude: coords?.lat || null,
            p_longitude: coords?.lng || null,
            p_precisao_gps: coords?.acc || null,
            p_liquidacao_id: liqId,
            p_user_id: vendedor?.user_id || null,
          });

          if (error) throw error;
          const res = Array.isArray(data) ? data[0] : data;
          if (res?.sucesso) {
            sucessos++;
            // Atualização otimista por parcela
            setPagasSet(prev => { const s = new Set(prev); s.add(p.parcela_id); return s; });
            setPagMap(prev => {
              const m = new Map(prev);
              m.set(p.parcela_id, {
                parcela_id: p.parcela_id,
                cliente_id: clienteModal.id,
                valor_pago_atual: valorDinheiro + credito,
                valor_credito_gerado: 0,
                valor_parcela: p.valor_parcela,
                data_pagamento: new Date().toISOString(),
                created_at: new Date().toISOString(),
                liquidacao_id: liqId || '',
              });
              return m;
            });
          } else {
            erroMsg = res?.mensagem || `Erro na parcela ${p.numero_parcela}`;
            break;
          }
        } catch (e: any) {
          erroMsg = e.message || `Erro na parcela ${p.numero_parcela}`;
          break;
        }
      }

      // Marcar cliente como pago na liquidação
      if (sucessos > 0) {
        setClientesPagosNaLiq(prev => { const s = new Set(prev); s.add(clienteModal.id); return s; });
        if (clienteModal.emprestimo_id) {
          atualizarSaldoLocalLiq(clienteModal.emprestimo_id);
          atualizarSaldoLocalTodos(clienteModal.emprestimo_id);
        }
      }

      setProcessando(false);

      if (erroMsg) {
        showAlert(t.erroGenerico || 'Erro', 
          `${sucessos}/${parcelas.length} ${lang === 'es' ? 'cuotas pagadas' : 'parcelas pagas'}. ${erroMsg}`);
      } else {
        showAlert(t.sucessoGenerico || 'Sucesso', 
          `${sucessos} ${lang === 'es' ? 'cuotas pagadas con éxito' : 'parcelas pagas com sucesso'}!`);
      }

      setClienteModal(null);
      setTimeout(() => loadLiq(), 500);
    };

    if (Platform.OS === 'web') {
      if (window.confirm(msgConfirm)) executar();
    } else {
      Alert.alert(
        lang === 'es' ? 'Confirmar pago múltiple' : 'Confirmar pagamento múltiplo',
        msgConfirm,
        [
          { text: t.cancelar || 'Cancelar', style: 'cancel' },
          { text: t.pagar || 'Pagar', style: 'default', onPress: executar },
        ]
      );
    }
  }, [processando, liqId, clienteModal, coords, vendedor, lang, t, recarregarAguardando]);

  const abrirEstorno = useCallback(async (parcela: ParcelaModal, operacaoAlvo?: string) => {
    console.log('[ESTORNO] abrirEstorno chamada, parcela:', parcela.parcela_id, 'numero:', parcela.numero_parcela);
    console.log('[ESTORNO] configVendedor:', configVendedor);
    
    if (!liqId) { showAlert(t.atencao, t.liquidacaoNecessaria); return; }
    if (!vendedor?.id || !vendedor?.rota_id) { showAlert(t.atencao, 'Vendedor não identificado'); return; }
    if (!clienteModal?.emprestimo_id) { showAlert(t.atencao, 'Empréstimo não identificado'); return; }

    // ============================================================
    // VALIDAÇÃO DE ORDEM LINEAR: Só pode estornar a última parcela paga
    // ============================================================
    try {
      // Buscar todas as parcelas pagas deste empréstimo na liquidação atual
      const { data: parcelasPagas, error: erroParcelas } = await supabase
        .from('emprestimo_parcelas')
        .select('id, numero_parcela, valor_pago, liquidacao_id')
        .eq('emprestimo_id', clienteModal.emprestimo_id)
        .eq('liquidacao_id', liqId)
        .gt('valor_pago', 0)
        .order('numero_parcela', { ascending: false });

      if (erroParcelas) {
        console.error('[ESTORNO] Erro ao buscar parcelas pagas:', erroParcelas);
      } else if (parcelasPagas && parcelasPagas.length > 0) {
        // A primeira da lista (ordem DESC) é a última parcela paga
        const ultimaParcelaPaga = parcelasPagas[0];
        console.log('[ESTORNO] Última parcela paga:', ultimaParcelaPaga.numero_parcela, 'Tentando estornar:', parcela.numero_parcela);
        
        if (parcela.numero_parcela < ultimaParcelaPaga.numero_parcela) {
          // Tentando estornar uma parcela anterior à última paga
          showAlert(
            lang === 'pt-BR' ? 'Ordem de Estorno' : 'Orden de Reversión',
            lang === 'pt-BR' 
              ? `Você deve estornar a parcela ${ultimaParcelaPaga.numero_parcela} primeiro, antes de estornar a parcela ${parcela.numero_parcela}.`
              : `Debe reversar la cuota ${ultimaParcelaPaga.numero_parcela} primero, antes de reversar la cuota ${parcela.numero_parcela}.`
          );
          return;
        }
      }
    } catch (e) {
      console.error('[ESTORNO] Erro na validação de ordem:', e);
    }

    // ============================================================
    // QUAIS RECEBIMENTOS ESTA PARCELA TEM
    // ------------------------------------------------------------
    // Um recebimento é um ato do vendedor — 1 para 1 com o lançamento em
    // `financeiro` —, e uma parcela pode ter vários, de dias diferentes.
    // O estorno apagava TODOS: era o desastre de 02/10/2026, em que o
    // Allan estornou para corrigir 14/08 e perdeu 07, 12 e 13/08 junto.
    // Ver sql/2026-11-14_estorno_mira_a_operacao.sql
    // ============================================================
    let recebimentos: RecebimentoEstorno[] = [];
    try {
      const { data: pgs, error: errPg } = await supabase
        .from('pagamentos_parcelas')
        .select('operacao_id, data_pagamento, valor_pago_atual, valor_credito_usado, forma_pagamento')
        .eq('parcela_id', parcela.parcela_id)
        .eq('estornado', false)
        .order('data_hora_pagamento', { ascending: false });
      if (errPg) throw errPg;

      // Agrupa por operação: uma operação pode ter mais de uma linha nesta
      // parcela, e o que o vendedor desfaz é a OPERAÇÃO.
      const porOperacao = new Map<string, RecebimentoEstorno>();
      for (const p of (pgs || []) as any[]) {
        const op: string | null = p.operacao_id || null;
        if (!op) continue;   // zero na base em 14/11; se aparecer, fica fora da escolha
        const atual = porOperacao.get(op);
        if (atual) {
          atual.valor += Number(p.valor_pago_atual || 0);
          atual.credito_usado += Number(p.valor_credito_usado || 0);
        } else {
          porOperacao.set(op, {
            operacao_id: op,
            data_pagamento: p.data_pagamento || null,
            valor: Number(p.valor_pago_atual || 0),
            credito_usado: Number(p.valor_credito_usado || 0),
            forma_pagamento: p.forma_pagamento || null,
          });
        }
      }
      recebimentos = Array.from(porOperacao.values());
      // A faixa "Recebido hoje" já diz QUAL recebimento (o mais novo do dia):
      // a lista fica só com ele, e não há o que escolher. Não achando (dado
      // mudou entre as duas leituras), segue a lista inteira.
      if (operacaoAlvo && porOperacao.has(operacaoAlvo)) {
        recebimentos = [porOperacao.get(operacaoAlvo)!];
      }
    } catch (e) {
      console.error('[ESTORNO] Erro ao buscar recebimentos:', e);
      // Degradação, não regressão: sem a lista o estorno vale a parcela
      // inteira, que é o comportamento de antes de 14/11/2026.
      recebimentos = [];
    }
    setRecebimentosEstorno(recebimentos);
    // Pré-escolhe o mais recente (a consulta vem DESC): é quase sempre o que
    // ele acabou de fazer e quer desfazer. Ele troca na lista; com um
    // recebimento só, lista nenhuma aparece.
    setOperacaoEstorno(recebimentos.length > 0 ? recebimentos[0].operacao_id : null);
    console.log('[ESTORNO] recebimentos vivos:', recebimentos.length);

    // ============================================================
    // VERIFICAÇÃO DE PERMISSÃO
    // ============================================================
    
    // Se permitir_exclusao_parcelas = true, abre direto.
    // Comparação robusta: o valor pode vir como boolean true, string "true"
    // ou número 1 dependendo de como o Postgres/PostgREST serializa. Uma
    // comparação estrita (=== true) falharia para "true"/1 e mandaria o
    // vendedor pelo caminho de autorização mesmo com o parâmetro habilitado.
    const permiteEstorno =
      configVendedor?.permitir_exclusao_parcelas === true ||
      String(configVendedor?.permitir_exclusao_parcelas).toLowerCase() === 'true' ||
      String(configVendedor?.permitir_exclusao_parcelas) === '1';
    console.log('[ESTORNO] permitir_exclusao_parcelas =', configVendedor?.permitir_exclusao_parcelas, '→ permite:', permiteEstorno);
    if (permiteEstorno) {
      console.log('[ESTORNO] Permitido, abrindo modal direto');
      setParcelaEstorno(parcela);
      setMotivoEstorno('');
      // Fecha o ParcelasModal antes de abrir o de confirmação. Sem isso, no
      // Android o modal de estorno renderiza ATRÁS do ParcelasModal e o
      // usuário não vê a confirmação ("nada acontece").
      setModalParcelasVisible(false);
      setModalEstornoVisible(true);
      return;
    }

    // Se permitir_exclusao_parcelas = false, verificar autorização
    console.log('[ESTORNO] Não permitido, verificando autorização...');
    try {
      const { data, error } = await supabase.rpc('fn_verificar_autorizacao', {
        p_vendedor_id: vendedor.id,
        p_rota_id: vendedor.rota_id,
        p_tipo: 'ESTORNO_PAGAMENTO',
        p_emprestimo_id: clienteModal?.emprestimo_id || null,
        p_parcela_id: parcela.parcela_id,  // Parcela específica
      });

      console.log('[ESTORNO] Resposta fn_verificar_autorizacao:', { data, error });

      if (error) {
        console.error('[ESTORNO] Erro ao verificar autorização:', error);
        showAlert(t.erroGenerico, 'Não foi possível verificar autorização');
        return;
      }

      const resultado = Array.isArray(data) ? data[0] : data;
      console.log('[ESTORNO] Resultado processado:', resultado);

      // Se autorizado, abre modal de estorno direto
      if (resultado?.autorizado) {
        console.log('[ESTORNO] Autorizado, abrindo modal de estorno');
        setParcelaEstorno(parcela);
        setMotivoEstorno('');
        setModalParcelasVisible(false);   // fecha ParcelasModal (ver nota acima)
        setModalEstornoVisible(true);
        return;
      }

      // Se requer solicitação, abrir modal de solicitação de autorização
      if (resultado?.requer_solicitacao) {
        console.log('[ESTORNO] Requer solicitação');
        // Verificar se já existe solicitação pendente
        if (resultado.solicitacao_pendente_id) {
          console.log('[ESTORNO] Já existe solicitação pendente:', resultado.solicitacao_pendente_id);
          showAlert(
            lang === 'pt-BR' ? 'Solicitação Pendente' : 'Solicitud Pendiente',
            lang === 'pt-BR' 
              ? 'Já existe uma solicitação de estorno pendente. Aguarde a aprovação do supervisor.'
              : 'Ya existe una solicitud de estorno pendiente. Espere la aprobación del supervisor.'
          );
          return;
        }

        // Abrir modal para criar solicitação
        console.log('[ESTORNO] Abrindo modal de solicitação de autorização...');
        setParcelaAguardandoAutorizacao(parcela);
        setMotivoSolicitacaoEstorno('');
        setModalParcelasVisible(false);   // fecha ParcelasModal (ver nota acima)
        setModalAutorizacaoEstornoVisible(true);
        console.log('[ESTORNO] Modal deveria estar visível agora');
        return;
      }

      // Bloqueio sem opção de solicitar
      showAlert(
        lang === 'pt-BR' ? 'Não permitido' : 'No permitido',
        resultado?.motivo || (lang === 'pt-BR' ? 'Estorno não permitido' : 'Estorno no permitido')
      );

    } catch (e: any) {
      console.error('Erro ao verificar autorização estorno:', e);
      showAlert(t.erroGenerico, mensagemErro(e, 'Erro ao verificar autorização'));
    }
  }, [liqId, t, vendedor, configVendedor, clienteModal, lang, showAlert]);

  // Função para enviar solicitação de autorização de estorno
  const enviarSolicitacaoEstorno = useCallback(async () => {
    if (!vendedor?.id || !vendedor?.rota_id || !parcelaAguardandoAutorizacao) return;
    
    if (!motivoSolicitacaoEstorno.trim()) {
      showAlert(t.atencao, lang === 'pt-BR' ? 'Informe o motivo da solicitação' : 'Informe el motivo de la solicitud');
      return;
    }

    setEnviandoSolicitacaoEstorno(true);
    try {
      const { data, error } = await supabase.rpc('fn_criar_solicitacao_autorizacao', {
        p_vendedor_id: vendedor.id,
        p_rota_id: vendedor.rota_id,
        p_tipo_solicitacao: 'ESTORNO_PAGAMENTO',
        p_motivo: motivoSolicitacaoEstorno.trim(),
        p_cliente_id: clienteModal?.id || null,  // Cliente (clienteModal.id é o cliente_id)
        p_emprestimo_id: clienteModal?.emprestimo_id || null,
        p_parcela_id: parcelaAguardandoAutorizacao?.parcela_id || null,  // Parcela específica
        // QUAL recebimento, para o supervisor aprovar o que ele pediu e não
        // a parcela inteira. Nulo cai no comportamento de antes de 14/11.
        p_operacao_id: operacaoEstorno,
      });

      if (error) throw error;

      const resultado = Array.isArray(data) ? data[0] : data;

      if (!resultado?.sucesso) {
        showAlert(t.erroGenerico, resultado?.mensagem || 'Não foi possível criar solicitação');
        return;
      }

      // Sucesso
      setModalAutorizacaoEstornoVisible(false);
      setParcelaAguardandoAutorizacao(null);
      setMotivoSolicitacaoEstorno('');
      
      showAlert(
        lang === 'pt-BR' ? 'Solicitação Enviada' : 'Solicitud Enviada',
        lang === 'pt-BR' 
          ? 'Sua solicitação foi enviada. Aguarde a aprovação do supervisor.'
          : 'Su solicitud ha sido enviada. Espere la aprobación del supervisor.'
      );

    } catch (e: any) {
      console.error('Erro ao criar solicitação:', e);
      showAlert(t.erroGenerico, mensagemErro(e, 'Erro ao enviar solicitação'));
    } finally {
      setEnviandoSolicitacaoEstorno(false);
    }
  }, [vendedor, parcelaAguardandoAutorizacao, motivoSolicitacaoEstorno, clienteModal, operacaoEstorno, t, lang, showAlert]);

  const confirmarEstorno = useCallback(async () => {
    if (!parcelaEstorno || !motivoEstorno.trim() || processando) return;
    
    setProcessando(true);
    try {
      const { data, error } = await supabase.rpc('fn_estornar_pagamento', { 
        p_parcela_id: parcelaEstorno.parcela_id, 
        p_motivo: motivoEstorno.trim(),
        p_vendedor_id: vendedor?.id,  // Passa o ID do vendedor logado
        // ⭐ GPS do estorno: registra ONDE o vendedor estava ao estornar
        // (auditoria). Mesmo coords usado no pagamento (useGPSTracking).
        p_latitude_estorno: coords?.lat || null,
        p_longitude_estorno: coords?.lng || null,
        p_precisao_gps_estorno: coords?.acc || null,
        // SÓ este recebimento. Nulo (consulta falhou) estorna a parcela
        // inteira, que é o comportamento de antes de 14/11/2026.
        p_operacao_id: operacaoEstorno
      });
      
      if (error) throw error;
      const res = Array.isArray(data) ? data[0] : data;
      
      if (res?.sucesso) {
        setModalEstornoVisible(false);
        setParcelaEstorno(null);
        setFiltro('todos'); // ⭐ Voltar para lista de pendentes após estorno (desmarca breadcrumb "pagos")
        Alert.alert(t.sucessoGenerico, res.mensagem || t.estornoSucesso);
        if (clienteModal?.emprestimo_id) { atualizarSaldoLocalLiq(clienteModal.emprestimo_id); atualizarSaldoLocalTodos(clienteModal.emprestimo_id); }
        if (clienteModal) abrirParcelas(clienteModal.id, clienteModal.nome, clienteModal.emprestimo_id);

        // ⭐ Atualização otimista: remover parcela do estado de pagas.
        // SÓ quando não sobrou recebimento: com estorno de uma operação a
        // parcela continua paga (parcial), e tirá-la daqui a mostraria como
        // não paga por um instante até o loadLiq corrigir.
        const sobrouRecebimento = !!operacaoEstorno && recebimentosEstorno.length > 1;
        const parcelaId = parcelaEstorno.parcela_id;
        const clienteId = clienteModal?.id || '';
        if (!sobrouRecebimento) {
          setPagasSet(prev => { const s = new Set(prev); s.delete(parcelaId); return s; });
          setPagMap(prev => { const m = new Map(prev); m.delete(parcelaId); return m; });
        }
        // Verificar se cliente tem outras parcelas pagas antes de removê-lo de clientesPagosNaLiq
        // (loadLiq em background vai corrigir)

        // ⭐ Recarregar dados ANTES de fechar para garantir lista atualizada
        await loadLiq(true);
      } else { 
        setModalEstornoVisible(false);
        // Estorno recusado nao deixa rastro: `estornado_por` so e gravado
        // quando da certo. Sem isto, "tentei estornar e nao deixou" nao tem
        // onde ser conferido.
        registrarAcao('ESTORNO_FALHOU', {
          vendedorId: vendedor?.id || '',
          registroId: parcelaEstorno?.parcela_id || null,
          detalhe: res?.mensagem || 'recusado sem mensagem',
          dados: { motivo: motivoEstorno },
        });
        Alert.alert(t.erroGenerico, res?.mensagem || t.estornoErro); 
      }
    } catch (e: any) { 
      console.error('Erro estorno:', e); 
      registrarAcao('ESTORNO_FALHOU', {
        vendedorId: vendedor?.id || '',
        registroId: parcelaEstorno?.parcela_id || null,
        detalhe: e?.message || 'erro sem mensagem',
        dados: { motivo: motivoEstorno, code: e?.code || null },
      });
      Alert.alert(t.erroGenerico, mensagemErro(e, t.estornoErro)); 
    }
    finally { setProcessando(false); }
  }, [parcelaEstorno, motivoEstorno, operacaoEstorno, recebimentosEstorno, vendedor, t, clienteModal, abrirParcelas, loadLiq, processando]);

  const grouped = useMemo((): ClienteAgrupado[] => {
    const m = new Map<string, ClienteAgrupado>();
    raw.forEach(r => {
      let g = m.get(r.cliente_id);
      if (!g) { g = { cliente_id: r.cliente_id, codigo_cliente: r.codigo_cliente, nome: r.nome, telefone_celular: r.telefone_celular, endereco: r.endereco, foto_url: r.foto_url || null, latitude: r.latitude, longitude: r.longitude, rota_id: r.rota_id, emprestimos: [], qtd_emprestimos: 0, tem_multiplos_vencimentos: false }; m.set(r.cliente_id, g); }
      
      // Verifica se já existe uma entrada para este empréstimo
      const existente = g.emprestimos.find(e => e.emprestimo_id === r.emprestimo_id);
      
      if (existente) {
        // Mesmo empréstimo — prefere parcela PENDENTE sobre PAGO
        const pi = pagMap.get(r.parcela_id);
        const rPago = isPaga(r.parcela_id, r.status_dia, pagasSet);
        const existentePago = isPaga(existente.parcela_id, existente.status_dia, pagasSet);
        
        // Substitui se a existente é paga e esta é pendente, ou se esta tem
        // menor número de parcela e as duas estão no MESMO estado.
        //
        // ⚠ O caso "as duas PAGAS" faltava, e o efeito aparecia na aba Pagos:
        // num empréstimo QUITADO nenhuma candidata é pendente, nenhuma regra
        // disparava, e a parcela que representa o card acabava sendo a
        // PRIMEIRA LINHA que a RPC devolveu — ou seja, a ordem do UNION ALL.
        // Medido em 06/11/2026 no andrÉ vinicius da silva (rota 2.2 Pegassus,
        // liquidação 30/10): dois empréstimos quitados no mesmo dia mostravam
        // "Parcela 3/4" e "Parcela 1/4", sem critério nenhum.
        //
        // O cartão agora escreve "Quitado" em vez do número nesse caso, mas o
        // desempate continua sendo necessário: a parcela escolhida também
        // decide vencimento, saldo e a parcela que o botão Pagar mira.
        if ((existentePago && !rPago)
            || (existentePago === rPago && r.numero_parcela < existente.numero_parcela)) {
          Object.assign(existente, {
            parcela_id: r.parcela_id, numero_parcela: r.numero_parcela,
            valor_parcela: r.valor_parcela, valor_pago_parcela: r.valor_pago_parcela,
            saldo_parcela: r.saldo_parcela, status_parcela: r.status_parcela,
            data_vencimento: r.data_vencimento, dia_referencia: (r as any).dia_referencia, ordem_visita_dia: r.ordem_visita_dia,
            tem_parcelas_vencidas: r.tem_parcelas_vencidas,
            total_parcelas_vencidas: r.total_parcelas_vencidas,
            valor_total_vencido: r.valor_total_vencido,
            status_dia: r.status_dia, is_parcela_atrasada: r.is_parcela_atrasada,
            saldo_emprestimo: r.saldo_emprestimo,
            pagamento_info: pi ? { valorPago: pi.valor_pago_atual, creditoGerado: pi.valor_credito_gerado, valorParcela: pi.valor_parcela, dataPagamento: pi.data_pagamento || null } : undefined,
          });
        }
        // Acumula atrasadas
        if (r.tem_parcelas_vencidas && r.total_parcelas_vencidas > existente.total_parcelas_vencidas) {
          existente.tem_parcelas_vencidas = r.tem_parcelas_vencidas;
          existente.total_parcelas_vencidas = r.total_parcelas_vencidas;
          existente.valor_total_vencido = r.valor_total_vencido;
        }
      } else {
        // Novo empréstimo para este cliente
        const pi = pagMap.get(r.parcela_id);
        g.emprestimos.push({ emprestimo_id: r.emprestimo_id, saldo_emprestimo: r.saldo_emprestimo, valor_principal: r.valor_principal, valor_total: (r as any).valor_total, numero_parcelas: r.numero_parcelas, status_emprestimo: r.status_emprestimo, ja_renovado: (r as any).ja_renovado === true, frequencia_pagamento: r.frequencia_pagamento, parcela_id: r.parcela_id, numero_parcela: r.numero_parcela, valor_parcela: r.valor_parcela, valor_pago_parcela: r.valor_pago_parcela, saldo_parcela: r.saldo_parcela, status_parcela: r.status_parcela, data_vencimento: r.data_vencimento, dia_referencia: (r as any).dia_referencia, ordem_visita_dia: r.ordem_visita_dia, tem_parcelas_vencidas: r.tem_parcelas_vencidas, total_parcelas_vencidas: r.total_parcelas_vencidas, valor_total_vencido: r.valor_total_vencido, status_dia: r.status_dia, is_parcela_atrasada: r.is_parcela_atrasada, pagamento_info: pi ? { valorPago: pi.valor_pago_atual, creditoGerado: pi.valor_credito_gerado, valorParcela: pi.valor_parcela, dataPagamento: pi.data_pagamento || null } : undefined, data_emprestimo: (r as any).data_emprestimo || null });
      }
    });
    m.forEach(g => { g.qtd_emprestimos = g.emprestimos.length; g.tem_multiplos_vencimentos = g.emprestimos.length > 1; });
    return Array.from(m.values());
  }, [raw, pagMap, pagasSet]);

  // Mapa parcela → empréstimo (o pagMap só guarda cliente_id). Usado para
  // somar o recebido POR conta nos clientes com 2+ empréstimos.
  const empDaParcela = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of raw) m.set(r.parcela_id, r.emprestimo_id);
    return m;
  }, [raw]);

  // Cliente é considerado "pago/visitado" se recebeu QUALQUER pagamento na liquidação atual
  // Regra de negócio: vendedor visitou, cobrou (mesmo parcial/atrasada) → sai da lista
  const isCliPago = useCallback((c: ClienteAgrupado) => clientesPagosNaLiq.has(c.cliente_id), [clientesPagosNaLiq]);

  // A mesma regra ("qualquer valor registrado → pago"), só que POR EMPRÉSTIMO.
  // A flag do banco é por CLIENTE; com crédito adicional o cliente tem duas
  // contas e cada uma vai para "Pagas" no seu próprio momento — a que ainda
  // não recebeu nada continua na lista de pendentes.
  const empsPagosNaLiq = useMemo(() => {
    const s = new Set<string>();
    pagMap.forEach((p, parcelaId) => {
      const eid = empDaParcela.get(parcelaId);
      if (!eid) return;
      const n = (p as any).valor_pago_nesta_liq;
      if (Number(n != null ? n : (p.valor_pago_atual || 0)) > 0) s.add(eid);
    });
    return s;
  }, [pagMap, empDaParcela]);

  // Momento do PRIMEIRO pagamento de cada empréstimo nesta liquidação. É o que
  // ordena a aba "Pagas" e o que o cabeçalho de hora do card mostra — os dois
  // precisam sair da mesma fonte, senão a ordem da lista não bate com as horas.
  const msPrimeiroPagEmp = useMemo(() => {
    const m = new Map<string, number>();
    pagMap.forEach((p, parcelaId) => {
      const eid = empDaParcela.get(parcelaId);
      if (!eid || !p.data_pagamento) return;
      const t = new Date(p.data_pagamento).getTime();
      if (isNaN(t)) return;
      const atual = m.get(eid);
      if (atual == null || t < atual) m.set(eid, t);
    });
    return m;
  }, [pagMap, empDaParcela]);

  const msDoItem = useCallback((emps: EmprestimoData[]) => {
    let ms = Infinity;
    for (const e of emps) {
      const t = msPrimeiroPagEmp.get(e.emprestimo_id);
      if (t != null && t < ms) ms = t;
    }
    return ms;
  }, [msPrimeiroPagEmp]);

  // Ids de quem tem ALGUMA parcela vencendo na data da liquidação.
  // Precisa varrer `raw` (uma linha por parcela) e não `grouped`: o
  // agrupamento guarda só UMA parcela por empréstimo, preferindo a pendente
  // de menor número. Um cliente com parcela atrasada e outra vencendo hoje
  // no mesmo empréstimo perdia a de hoje e caía em "Atrasados".
  const idsVencDia = useMemo(() => {
    const ids = new Set<string>();
    if (!dataLiq) return ids;
    for (const r of raw) {
      if (String(r.data_vencimento || '').substring(0, 10) === dataLiq) ids.add(r.cliente_id);
    }
    return ids;
  }, [raw, dataLiq]);

  const ehDoDiaCli = useCallback(
    (c: ClienteAgrupado) => (!dataLiq ? true : idsVencDia.has(c.cliente_id)),
    [idsVencDia, dataLiq]
  );

  // Transforma os clientes (já filtrados por escopo/busca) nos cards da lista.
  // O cliente com 2+ contas é tratado conta a conta: na aba "Pagas" cada conta
  // paga vira um card próprio; nas pendentes fica um card só, com as contas
  // que ainda não receberam nada.
  const montarItens = useCallback((base: ClienteAgrupado[], alvo: FiltroLiquidacao): ItemLista[] => {
    const itens: ItemLista[] = [];
    const temAtraso = (emps: EmprestimoData[]) =>
      emps.some(e => e.status_dia === 'EM_ATRASO' || e.is_parcela_atrasada || e.tem_parcelas_vencidas);

    for (const c of base) {
      const multi = c.emprestimos.length >= 2;

      if (alvo === 'pagas') {
        if (!multi) {
          if (!isCliPago(c)) continue;
          itens.push({ key: c.cliente_id, nome: c.nome, cliente: c, emprestimos: c.emprestimos, ms: msDoItem(c.emprestimos) });
          continue;
        }
        for (const e of c.emprestimos) {
          if (!empsPagosNaLiq.has(e.emprestimo_id)) continue;
          itens.push({ key: `${c.cliente_id}|${e.emprestimo_id}`, nome: c.nome, cliente: c, emprestimos: [e], ms: msDoItem([e]) });
        }
        continue;
      }

      // Pendentes ('todos') e 'atrasados': só as contas que ainda não receberam
      // nada. Com 1 empréstimo vale a flag de cliente do banco, como sempre.
      const pend = multi ? c.emprestimos.filter(e => !empsPagosNaLiq.has(e.emprestimo_id)) : c.emprestimos;
      if (multi ? pend.length === 0 : isCliPago(c)) continue;
      if (alvo === 'atrasados' && !temAtraso(pend)) continue;
      itens.push({ key: c.cliente_id, nome: c.nome, cliente: c, emprestimos: pend, ms: Infinity });
    }
    return itens;
  }, [isCliPago, empsPagosNaLiq, msDoItem]);

  // ── Funil único ──
  //
  // A lista e os contadores do drawer PRECISAM sair daqui, variando só o
  // escopo de vencimento. Antes os contadores olhavam `grouped` cru — clientes
  // antes de `montarItens`, antes do filtro de frequência e antes da busca — e
  // por isso o badge dizia 14 enquanto a tela mostrava menos. Item pago, por
  // exemplo, é descartado por `montarItens` e nunca chegava a ser descontado
  // do número.
  const funilItens = useCallback((venc: 'todos' | 'dia' | 'atrasados', dia: number | null = filtroDiaSemana) => {
    let r = [...grouped];
    // Escopo só faz sentido no braço da liquidação; a aba "Todos" é a carteira
    if (tab === 'liquidacao' && venc === 'dia') r = r.filter(ehDoDiaCli);
    else if (tab === 'liquidacao' && venc === 'atrasados') r = r.filter(c => !ehDoDiaCli(c));
    if (busca.trim()) { const b = normalizarBusca(busca); r = r.filter(c => normalizarBusca(c.nome).includes(b) || (c.telefone_celular && c.telefone_celular.includes(b)) || (c.endereco && normalizarBusca(c.endereco).includes(b))); }
    // ⭐ O filtro corta os EMPRÉSTIMOS, não só o cliente.
    //
    // Era `.some(...)`: decidia se o cliente entrava, mas entregava a lista de
    // empréstimos intacta ao card. Um cliente com um diário e um semanal
    // passava em "Diários" e o card renderizava OS DOIS — o semanal aparecendo
    // dentro do filtro de diários, relatado pelo campo em 12/08 e 24/08.
    //
    // Cortando o array, o card também deixa de virar carrossel quando sobra um
    // empréstimo só: ele decide isso por `emprestimos.length >= 2`.
    if (filtroFrequencia !== 'todos') {
      r = r
        .map(c => ({ ...c, emprestimos: c.emprestimos.filter(e => e.frequencia_pagamento === filtroFrequencia) }))
        .filter(c => c.emprestimos.length > 0);
    }
    // O dia programado chega depois da lista — leitura sob demanda —, então é
    // injetado aqui. Só custa quando há o que injetar.
    if (Object.keys(diasSemana).length) {
      r = r.map(c => ({
        ...c,
        emprestimos: c.emprestimos.map(e => (
          e.frequencia_pagamento === 'SEMANAL' && diasSemana[e.emprestimo_id] != null
            ? { ...e, dias_semana_cobranca: diasSemana[e.emprestimo_id] }
            : e
        )),
      }));
    }
    // Mesmo corte por EMPRÉSTIMO do breadcrumb da aba Todos.
    if (dia != null) {
      r = r
        .map(c => ({ ...c, emprestimos: c.emprestimos.filter(e => (diasSemana[e.emprestimo_id] || []).includes(dia as any)) }))
        .filter(c => c.emprestimos.length > 0);
    }

    return montarItens(r, filtro);
  }, [grouped, tab, ehDoDiaCli, busca, filtroFrequencia, filtroDiaSemana, diasSemana, filtro, montarItens]);

  const filtered = useMemo(() => {
    const itens = funilItens(filtroVencimento);

    if (filtro === 'pagas') {
      // #40: a aba Pagos ordena pela ORDEM EM QUE OS PAGAMENTOS FORAM
      // REGISTRADOS, CRESCENTE — quem pagou primeiro aparece primeiro, para o
      // vendedor conferir a operação na sequência real. Com 2+ contas a
      // posição é a da CONTA, não a do cliente: o mesmo cliente pode aparecer
      // às 10h e de novo às 13h, com outros clientes no meio.
      itens.sort((a, b) => (a.ms !== b.ms ? a.ms - b.ms : a.nome.localeCompare(b.nome)));
    } else {
      itens.sort(ord === 'rota'
        ? (a, b) => {
            const oa = ordemRotaMap.get(a.cliente.cliente_id) ?? 9999;
            const ob = ordemRotaMap.get(b.cliente.cliente_id) ?? 9999;
            if (oa !== ob) return oa - ob;
            return a.nome.localeCompare(b.nome);
          }
        : (a, b) => a.nome.localeCompare(b.nome));
    }
    return itens;
  }, [funilItens, filtroVencimento, filtro, ord, ordemRotaMap]);

  // Base dos contadores segue o escopo: com "Do dia" ativo, os números dos
  // segmentos precisam refletir a lista exibida.
  const baseLiq = useMemo(() => {
    if (filtroVencimento === 'dia') return grouped.filter(ehDoDiaCli);
    if (filtroVencimento === 'atrasados') return grouped.filter(c => !ehDoDiaCli(c));
    return grouped;
  }, [grouped, filtroVencimento, ehDoDiaCli]);

  // Mesmo funil da lista, só trocando o escopo: o badge passa a ser o número
  // de cards que aquela opção realmente mostra.
  const cntVencDia = useMemo(() => funilItens('dia').length, [funilItens]);
  const cntVencAtrasados = useMemo(() => funilItens('atrasados').length, [funilItens]);
  const cntVencTodos = useMemo(() => funilItens('todos').length, [funilItens]);

  // Contam CARDS, não clientes — é o que a lista mostra. Só difere para quem
  // tem 2+ contas: em "Pagas" cada conta paga conta como um card.
  const cntTotal = useMemo(() => montarItens(baseLiq, 'todos').length, [baseLiq, montarItens]);
  const cntAtraso = useMemo(() => montarItens(baseLiq, 'atrasados').length, [baseLiq, montarItens]);
  const cntPagas = useMemo(() => montarItens(baseLiq, 'pagas').length, [baseLiq, montarItens]);
  const cntTotalGeral = grouped.length;

  const clientesLiqIds = useMemo(() => new Set(grouped.map(c => c.cliente_id)), [grouped]);
  const eIdx = (cid: string) => empIdxMap[cid] || 0;
  const eSet = (cid: string, i: number) => setEmpIdxMap(p => ({ ...p, [cid]: i }));

 const renderCard = (it: ItemLista) => {
    const c = it.cliente;
    const emps = it.emprestimos;
    const multi = emps.length >= 2;
    // O card só enxerga as contas DESTE item. Na aba "Pagas" cada conta paga é
    // um card separado; nas pendentes ficam as contas ainda não cobradas.
    const clienteDoCard: ClienteAgrupado = emps.length === c.emprestimos.length
      ? c
      : { ...c, emprestimos: emps, qtd_emprestimos: emps.length, tem_multiplos_vencimentos: emps.length > 1 };
    const e = emps[Math.min(eIdx(c.cliente_id), emps.length - 1)];
    // Com 2+ contas a regra vale por conta; com 1 vale a flag do banco.
    const clienteEstaPago = c.emprestimos.length >= 2
      ? emps.every(x => empsPagosNaLiq.has(x.emprestimo_id))
      : isCliPago(c);

    // Recebido NESTA liquidação, quebrado por empréstimo. Dinheiro real =
    // valor pago − crédito usado. Usa os campos por-liquidação (uma parcela
    // paga em vários dias mostra em cada dia só o que entrou naquele dia),
    // com fallback para o acumulado se a RPC antiga não trouxer o campo.
    type ResumoLinha = { dinheiroReal: number; creditoUsado: number; creditoGerado: number; qtdParcelas: number; somaParcelas: number; valorUnitario?: number | null };
    const porEmp: Record<string, ResumoLinha> = {};
    pagMap.forEach((p, parcelaId) => {
      if (p.cliente_id !== c.cliente_id) return;
      const eid = empDaParcela.get(parcelaId);
      if (!eid) return;
      const pnl = (p as any).valor_pago_nesta_liq;
      const cnl = (p as any).valor_credito_usado_nesta_liq;
      const pagoLiq = pnl != null ? Number(pnl) : (Number(p.valor_pago_atual) || 0);
      const credLiq = cnl != null ? Number(cnl) : (Number((p as any).valor_credito_usado) || 0);
      const credGer = Number((p as any).valor_credito_gerado) || 0;
      const vParc = Number(p.valor_parcela) || 0;
      const a = porEmp[eid] || (porEmp[eid] = { dinheiroReal: 0, creditoUsado: 0, creditoGerado: 0, qtdParcelas: 0, somaParcelas: 0, valorUnitario: null });
      a.dinheiroReal += pagoLiq - credLiq;
      a.creditoUsado += credLiq;
      a.creditoGerado += credGer;
      a.somaParcelas += vParc;
      a.qtdParcelas += 1;
      if (a.qtdParcelas === 1) a.valorUnitario = vParc;
      else if (a.valorUnitario != null && Math.round(a.valorUnitario * 100) !== Math.round(vParc * 100)) a.valorUnitario = null;
    });

    // ⭐ O crédito exibido é só o que veio de FORA do dia.
    //
    // Um pagamento grande numa parcela pequena gera crédito que a auto-quitação
    // consome na mesma operação. Somar esse crédito ao dinheiro recebido faz a
    // tela mentir: o thalles pagou $576 e o card mostrava "$576 recebido +
    // $504 crédito" para 8 parcelas de $72 — soma $1.080 para uma conta de
    // $576. O crédito gerado e consumido no mesmo dia é circulação interna,
    // não dinheiro adicional.
    for (const k of Object.keys(porEmp)) {
      const a = porEmp[k];
      a.creditoUsado = Math.max(0, a.creditoUsado - a.creditoGerado);
    }

    // Carrossel: cada slide mostra o resumo da sua conta.
    const resumoPorEmprestimo = multi ? porEmp : undefined;
    // Card simples na aba Pagos: o resumo é o da única conta do card.
    const resumoPago = (filtro === 'pagas' && !multi) ? porEmp[e.emprestimo_id] : undefined;

    if (typeof __DEV__ !== 'undefined' && __DEV__ && filtro === 'pagas') {
      console.log('🔎 RESUMO_PAGO', c.nome, { conta: e.emprestimo_id, resumo: porEmp[e.emprestimo_id] });
    }
    return (
      <ClienteCardLiquidacao
        key={it.key}
        mostrarCredito={trabalhaCredito}
        cliente={clienteDoCard}
        emprestimo={e}
        expanded={expanded === it.key}
        pagasSet={pagasSet}
        naoPagosSet={naoPagosSet}
        liqId={liqId}
        isViz={isViz}
        isClientePago={clienteEstaPago}
        resumoPago={resumoPago}
        resumoPorEmprestimo={resumoPorEmprestimo}
        dataReferencia={dataLiq}
        configCobranca={configCobranca}
        lang={lang}
        notasCount={notasCountMap.get(c.cliente_id) || 0}
        t={t}
        compacto={compacto}
        chaveExpand={it.key}
        onToggleExpand={toggleExpandLiq}
        onPagar={abrirPagamento}
        onPagarProxima={abrirPagamentoProxima}
        permiteNovoPagamento={filtro === 'pagas'}
        onRenovar={(cli) => {
          // Mesmo fluxo do onNovoEmprestimo do card de Todos: `NovoCliente`
          // com `clienteExistente`, e `useBuscaDocumento` decide renovação ×
          // adicional pelo que o cliente tem em aberto. ⚠ Sem `documento`
          // aqui — ver o comentário na chamada do card de Todos (14/11/2026).
          const nav = navigation.getParent() || navigation;
          nav.navigate('NovoCliente', { dataLiq,
            clienteExistente: { id: cli.id, nome: cli.nome, telefone_celular: cli.telefone_celular || '' },
          });
        }}
        onAbrirParcelas={abrirParcelas}
        onAbrirNotas={abrirNotasCliente}
        onAbrirDetalhes={abrirDetalhesCliente}
        onNaoPago={abrirNaoPago}
      />
    );
  };

  // ── Handlers estáveis ──
  //
  // Eram arrows inline no JSX: identidade nova a cada render, o que anula
  // qualquer React.memo nos cards. Como só chamam setters (estáveis por
  // contrato do React), useCallback com deps vazias é seguro e não cria
  // closure velha.
  //
  // O LayoutAnimation é o que conserta a "transição não natural": sem ele o
  // conteúdo do card aparece de uma vez, e num aparelho lento isso lê como
  // travada. Com ele, o Android anima a mudança de altura nativamente, sem
  // custo de JS.
  useEffect(() => {
    AsyncStorage.getItem(CHAVE_COMPACTO)
      .then(v => { if (v === '1') setCompacto(true); })
      .catch(() => {});
  }, []);

  // Grava junto com a animação: a troca de densidade mexe na altura de todos
  // os cards de uma vez, e sem LayoutAnimation ela pisca.
  const alternarCompacto = useCallback(() => {
    LayoutAnimation.configureNext(ANIM_EXPANDIR);
    setCompacto(v => {
      const novo = !v;
      AsyncStorage.setItem(CHAVE_COMPACTO, novo ? '1' : '0').catch(() => {});
      return novo;
    });
  }, []);

  const toggleExpandLiq = useCallback((chave: string) => {
    LayoutAnimation.configureNext(ANIM_EXPANDIR);
    setExpanded(p => (p === chave ? null : chave));
  }, []);

  const toggleExpandTodos = useCallback((chave: string) => {
    LayoutAnimation.configureNext(ANIM_EXPANDIR);
    setExpandedTodos(p => (p === chave ? null : chave));
  }, []);

  const abrirNotasCliente = useCallback((id: string, nome: string) => {
    setNotasClienteId(id);
    setNotasClienteNome(nome);
    setModalNotasClienteVisible(true);
  }, []);

  const abrirDetalhesCliente = useCallback((cli: any) => {
    setDetalhesCliente(cli);
    setModalDetalhesVisible(true);
  }, []);

  // Busca o dia programado dos semanais SÓ quando ele vai ser usado: aba Todos
  // aberta, ou filtro Semanal ligado. Fora daí não há chamada nenhuma, e o
  // carregamento diário segue com a sua única onda.
  //
  // A chave é a lista de ids, não o array: `todosList` ganha identidade nova a
  // cada recarga e dispararia a busca de novo sem nada ter mudado.
  const idsSemanais = useMemo(() => {
    const ids: string[] = [];
    // Os dois lados usam nomes diferentes para a mesma chave: `id` na aba
    // Todos, `emprestimo_id` na Liquidação.
    if (tab === 'todos' || filtroFrequencia === 'SEMANAL') {
      for (const c of todosList) {
        for (const e of c.emprestimos) {
          if (e.frequencia_pagamento === 'SEMANAL') ids.push(e.id);
        }
      }
    }
    if (tab === 'liquidacao' || filtroFrequencia === 'SEMANAL') {
      for (const c of grouped) {
        for (const e of c.emprestimos) {
          if (e.frequencia_pagamento === 'SEMANAL') ids.push(e.emprestimo_id);
        }
      }
    }
    return Array.from(new Set(ids)).sort().join(',');
  }, [tab, filtroFrequencia, todosList, grouped]);

  useEffect(() => {
    if (!idsSemanais) return;
    let vivo = true;
    buscarDiasSemana(idsSemanais.split(',')).then(m => { if (vivo) setDiasSemana(m); });
    return () => { vivo = false; };
  }, [idsSemanais]);

  const filtrarTodos = useCallback((dia: number | null) => {
    let r = [...todosList];
    // Ocultar clientes da liquidação atual
    if (ocultarLiquidacao && clientesLiqIds.size > 0) { r = r.filter(c => !clientesLiqIds.has(c.id)); }
    // Busca por texto
    if (busca.trim()) { const b = normalizarBusca(busca); r = r.filter(c => normalizarBusca(c.nome).includes(b) || (c.telefone_celular && c.telefone_celular.includes(b))); }
    // ⭐ Tipo e frequência cortam os EMPRÉSTIMOS, não só o cliente.
    //
    // Mesmo defeito da aba Liquidação (ver `filtered`): o `.some(...)` decidia
    // se o cliente entrava e deixava a lista de empréstimos inteira. Esta aba
    // renderiza um card POR EMPRÉSTIMO, então os de outra modalidade apareciam
    // lado a lado com os filtrados.
    if (filtroTipo !== 'todos') {
      r = r
        .map(c => ({ ...c, emprestimos: c.emprestimos.filter(e => e.tipo_emprestimo === filtroTipo) }))
        .filter(c => c.emprestimos.length > 0);
    }
    if (filtroFrequencia !== 'todos') {
      r = r
        .map(c => ({ ...c, emprestimos: c.emprestimos.filter(e => e.frequencia_pagamento === filtroFrequencia) }))
        .filter(c => c.emprestimos.length > 0);
    }
    // O dia programado entra aqui, e não na montagem da lista, porque chega
    // depois — leitura sob demanda. Só custa quando há o que injetar.
    if (Object.keys(diasSemana).length) {
      r = r.map(c => ({
        ...c,
        emprestimos: c.emprestimos.map(e => (
          e.frequencia_pagamento === 'SEMANAL' && diasSemana[e.id] != null
            ? { ...e, dias_semana_cobranca: diasSemana[e.id] }
            : e
        )),
      }));
    }
    // Breadcrumb dos dias: corta os EMPRÉSTIMOS, como os filtros acima, e não
    // só o cliente — senão um semanal de terça apareceria no filtro de quinta
    // porque o mesmo cliente tem outro empréstimo naquele dia.
    if (dia != null) {
      r = r
        .map(c => ({ ...c, emprestimos: c.emprestimos.filter(e => (diasSemana[e.id] || []).includes(dia as any)) }))
        .filter(c => c.emprestimos.length > 0);
    }
    // Filtro por SITUAÇÃO DO CLIENTE NA CARTEIRA, derivada do status dos
    // empréstimos.
    //
    // ⚠ `status` tem DOIS donos neste schema, e esta tela carrega os dois:
    //   `emprestimos.status`  ATIVO | VENCIDO | QUITADO | RENEGOCIADO  ← aqui
    //   `clientes.status`     ATIVO | INATIVO | SUSPENSO               ← o selo
    //                         "suspenso" de ClienteCardTodos
    //
    // Até 05/11/2026 as opções eram o status do EMPRÉSTIMO, literal, numa aba
    // que lista CLIENTES. "Ativo" errava nos dois sentidos, medido: escondia
    // 313 clientes cujo empréstimo está VENCIDO — carteira em aberto, e
    // justamente quem o vendedor mais precisa ver — e contava como "Ativo" 40
    // clientes INATIVO ou SUSPENSO no cadastro. O Julio leu o rótulo e pediu
    // a conferência da carteira contra a soma das abas; o rótulo é que estava
    // errado.
    //
    // O braço QUITADO JÁ era de nível cliente desde sempre, com o comentário
    // dizendo isso — uma opção traduzia empréstimo→cliente e três não, na
    // mesma lista. Agora as três primeiras seguem a mesma régua.
    //
    // "Em atraso" é SUBCONJUNTO de "Em aberto", de propósito: é detalhamento,
    // não partição. Era a objeção contra sobrepor duas opções, e ela cai
    // quando a lista passa a ser de situação do cliente.
    if (filtroStatus !== 'todos') {
      const temAberto = (c: ClienteTodos) =>
        c.emprestimos.some(e => e.status === 'ATIVO' || e.status === 'VENCIDO');
      if (filtroStatus === 'ABERTO') {
        r = r.filter(temAberto);
      } else if (filtroStatus === 'ATRASO') {
        // Pela DATA OPERACIONAL, nunca por `emprestimos.status`: o 'VENCIDO'
        // dali nasce do gatilho que compara com CURRENT_DATE (UTC), então
        // marca a parcela no PRÓPRIO dia do vencimento num dia retroativo ou
        // depois das 21h, e esquece quem venceu sem a parcela ser tocada.
        // Medido em 19/11/2026: 1.581 empréstimos atrasados de verdade e o
        // filtro mostrava 326 — 5 deles sem atraso nenhum. `total_parcelas_vencidas`
        // é a mesma conta do card ao lado (`useClientesTodos`, `venc < dataOperacional`).
        r = r.filter(c => c.emprestimos.some(e =>
          (e.status === 'ATIVO' || e.status === 'VENCIDO') && (e.total_parcelas_vencidas || 0) > 0));
      } else if (filtroStatus === 'QUITADO') {
        // Cliente quitado = tem empréstimo QUITADO e NÃO tem nenhum em aberto
        r = r.filter(c => c.emprestimos.some(e => e.status === 'QUITADO') && !temAberto(c));
      } else {
        // RENEGOCIADO é HISTÓRICO, não situação — daí o rótulo "Já renegociou"
        // e a comparação literal. Dos 15 clientes que têm um, 9 seguem com
        // empréstimo em aberto: espelhar o QUITADO aqui esconderia esses 9.
        r = r.filter(c => c.emprestimos.some(e => e.status === filtroStatus));
      }
    }
    // Ordenação: por ordem da rota se disponível, senão A-Z
    r.sort((a, b) => {
      const oa = ordemRotaMap.get(a.id) ?? 9999;
      const ob = ordemRotaMap.get(b.id) ?? 9999;
      if (oa !== ob) return oa - ob;
      return a.nome.localeCompare(b.nome);
    });
    return r;
  }, [todosList, busca, filtroTipo, filtroStatus, filtroFrequencia, diasSemana, ocultarLiquidacao, clientesLiqIds, ordemRotaMap]);
  const todosFilt = useMemo(() => filtrarTodos(filtroDiaSemana), [filtrarTodos, filtroDiaSemana]);

  // Quantos clientes por dia no breadcrumb do Semanal.
  //
  // ⚠ Cada número sai da MESMA conta que monta a lista — o funil da aba
  // ativa, com TODOS os filtros ligados —, trocando só o dia. Relato do Julio
  // em 16/11/2026: com "Semanal" + "Em aberto" a lista caía de 13 para 9 e os
  // dias seguiam contando os 13, porque a contagem lia a lista CRUA da aba.
  // Contando pelo funil, o número de cada dia é exatamente o que aparece ao
  // tocar nele — por construção, não por cuidado. É a regra "resumo e lista
  // têm de usar a mesma função" (CLAUDE.md).
  //
  // Sete passadas no funil, e só com o Semanal ligado: a lista é de uma rota
  // (centenas de clientes), e o custo só existe quando a fileira aparece.
  const contagemPorDia = useMemo(() => {
    const c = [0, 0, 0, 0, 0, 0, 0];
    if (filtroFrequencia !== 'SEMANAL') return c;
    for (let d = 0; d < 7; d++) {
      const ids = tab === 'todos'
        ? filtrarTodos(d).map(x => x.id)
        : funilItens(filtroVencimento, d).map(x => x.cliente.cliente_id);
      c[d] = new Set(ids).size;
    }
    return c;
  }, [filtroFrequencia, tab, filtrarTodos, funilItens, filtroVencimento]);

  // Breadcrumb dos dias da semana, compartilhado pelas DUAS listas: os três
  // braços do topo — Liquidação, Pagas e Todos — levam a uma delas, e filtrar
  // por dia só num deles não faria sentido.
  //
  // Só existe com o filtro Semanal ligado: fora dele a fileira não filtraria
  // nada e roubaria altura da lista.
  //
  // Iniciais em vez de nomes porque cabem sete numa linha; as letras repetidas
  // (S-T-Q-Q-S-S) se desambiguam pela ordem do calendário, que é como qualquer
  // agenda as apresenta.
  const breadcrumbDias = filtroFrequencia !== 'SEMANAL' ? null : (
    <View style={S.diasBc}>
      {DIAS_SEMANA_CURTO.map((ini, d) => {
        const qtd = contagemPorDia[d];
        const on = filtroDiaSemana === d;
        const off = qtd === 0 && !on;
        return (
          <TouchableOpacity
            key={d}
            style={[S.diaBc, on && S.diaBcOn, off && S.diaBcOff]}
            onPress={() => setFiltroDiaSemana(on ? null : d)}
            disabled={off}
            activeOpacity={0.7}
          >
            <Text style={[S.diaBcTx, on && S.diaBcTxOn, off && S.diaBcTxOff]}>{ini}</Text>
            {qtd > 0 && <Text style={[S.diaBcQtd, on && S.diaBcQtdOn]}>{qtd}</Text>}
          </TouchableOpacity>
        );
      })}
    </View>
  );


  const renderTodos = (c: ClienteTodos) => {
    // Default: ativo/vencido primeiro; sem ativo, usa o último (mais recente)
    const defaultIdx = (() => {
      if (!c.emprestimos.length) return 0;
      const iAtivo = c.emprestimos.findIndex(e => e.status === 'ATIVO' || e.status === 'VENCIDO');
      if (iAtivo >= 0) return iAtivo;
      return c.emprestimos.length - 1;
    })();
    const ei = empIdxTodos[c.id] ?? defaultIdx;
    const emp = c.emprestimos[Math.min(ei, c.emprestimos.length - 1)];
    return (
      <ClienteCardTodos
        key={c.id}
        mostrarCredito={trabalhaCredito}
        cliente={c}
        emprestimo={emp}
        empIdx={ei}
        expanded={expandedTodos === c.id}
        modoReordenar={modoReordenar}
        lang={lang}
        notasCount={notasCountMap.get(c.id) || 0}
        todosMode={true}
        t={t}
        compacto={compacto}
        chaveExpand={c.id}
        onToggleExpand={toggleExpandTodos}
        onLongPressStart={() => {
          longPressTimer.current = setTimeout(() => {
            longPressTimer.current = null;
            const lista = [...todosList].sort((a, b) => {
              const oa = ordemRotaMap.get(a.id) ?? 9999;
              const ob = ordemRotaMap.get(b.id) ?? 9999;
              if (oa !== ob) return oa - ob;
              return a.nome.localeCompare(b.nome);
            });
            setListaReordenar(lista);
            setModoReordenar(true);
          }, 600);
        }}
        onLongPressEnd={() => { if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null; } }}
        onChangeEmpIdx={(newIdx) => setEmpIdxTodos(p => ({ ...p, [c.id]: newIdx }))}
        dataReferencia={dataLiq}
        configCobranca={configCobranca}
        onAbrirParcelas={abrirParcelas}
        onPagar={pagarClienteTodos}
        onAbrirNotas={abrirNotasCliente}
        onAbrirDetalhes={abrirDetalhesCliente}
        solicitacaoRenovacao={solicitacoesRenovacaoMap.get(c.id) || null}
        onNovoEmprestimo={(cli) => {
          const nav = navigation.getParent() || navigation;
          // ⚠ NAO mande `documento` aqui. Ate 14/11/2026 as quatro
          // chamadas deste arquivo mandavam `documento: cli.codigo_cliente`,
          // e o submit da venda regravava o CODIGO sobre o documento de
          // verdade -- 1.083 de 3.297 clientes. Ver o comentario em
          // `useNovaVendaSubmit`. O payload do card NAO TEM o documento (nem
          // o da aba Todos, nem o do modal de detalhes), e `useBuscaDocumento`
          // ja consulta o cliente por id quando entra por aqui: e dali que o
          // documento tem de vir, nunca de um campo parecido.
          nav.navigate('NovoCliente', { dataLiq, 
            clienteExistente: { 
              id: cli.id, 
              nome: cli.nome, 
              telefone_celular: cli.telefone_celular 
            } 
          });
        }}
        onAlterarSolicitacaoRenovacao={async (cli, solicId, empQuitadoId, valorSolic, statusSolic) => {
          // Busca os termos exatamente como o vendedor pediu (persistidos em
          // renovacoes_pendentes no momento do bloqueio), não os do empréstimo
          // antigo quitado — é isso que preserva a data que ele escolheu.
          const { data: sa } = await supabase
            .from('solicitacoes_autorizacao')
            .select('renovacao_pendente_id')
            .eq('id', solicId)
            .single();

          let termos: any = null;
          if (sa?.renovacao_pendente_id) {
            const { data: rp } = await supabase.rpc('fn_buscar_detalhes_renovacao_pendente', {
              p_renovacao_pendente_id: sa.renovacao_pendente_id,
            });
            termos = Array.isArray(rp) ? rp[0] : rp;
          }

          const nav = navigation.getParent() || navigation;
          nav.navigate('NovoCliente', { dataLiq,
            clienteExistente: { id: cli.id, nome: cli.nome, telefone_celular: cli.telefone_celular },
            solicitacaoRenovacao: {
              solic_id: solicId,
              // APROVADO trava valor e taxa no formulário; PENDENTE deixa livre
              status: statusSolic,
              valor_principal: termos?.valor_aprovado ?? termos?.valor_principal ?? valorSolic,
              numero_parcelas: termos?.numero_parcelas || 10,
              taxa_juros: termos?.taxa_juros || 20,
              frequencia: termos?.frequencia || 'DIARIO',
              dia_semana_cobranca: termos?.dia_semana_cobranca ?? null,
              // ⚠ O PLURAL TAMBEM, senao a autorizacao perde os dias.
              //
              // Faltava `dias_semana_cobranca` nos dois handlers daqui.
              // `useBuscaDocumento` sempre repassou, e o formulario prefere o
              // plural quando ele vem preenchido — entao uma renovacao semanal
              // aprovada para terca E quinta, aberta pelo card, chegava com o
              // escalar e cobrava um dia so. O admin autorizou dois.
              dias_semana_cobranca: termos?.dias_semana_cobranca ?? null,
              dia_mes_cobranca: termos?.dia_mes_cobranca ?? null,
              dias_mes_cobranca: termos?.dias_mes_cobranca ?? null,
              iniciar_proximo_mes: termos?.iniciar_proximo_mes ?? false,
              data_primeiro_vencimento: termos?.data_primeiro_vencimento ?? null,
              observacoes_emprestimo: termos?.observacoes_emprestimo ?? null,
              microseguro_valor: termos?.microseguro_valor ?? null,
            },
          });
        }}
        onCancelarSolicitacaoRenovacao={async (solicId) => {
          await supabase
            .from('solicitacoes_autorizacao')
            .update({ status: 'CANCELADO', motivo_resolucao: 'Cancelado pelo vendedor', data_resolucao: new Date().toISOString() })
            .eq('id', solicId);
          setSolicitacoesRenovacaoMap(prev => { const m = new Map(prev); m.forEach((v, k) => { if (v.solic_id === solicId) m.delete(k); }); return m; });
        }}
      />
    );
  };


  if (modoReordenar) {
    return (
      <ReordenarModal
        listaReordenar={listaReordenar}
        salvandoOrdem={salvandoOrdem}
        lang={lang}
        onCancelar={cancelarReordenar}
        onSalvar={salvarOrdem}
        onMoverItem={moverItem}
        onMoverParaPosicao={moverParaPosicao}
      />
    );
  }

  // Spinner de tela cheia SÓ na primeira carga, quando não há nada a mostrar.
  // Com lista em tela, a recarga é reconciliação em segundo plano (ver o
  // comentário em useClientesLiquidacao) e a tela continua utilizável.
  if (loading && raw.length === 0) return (<View style={S.lW}><ActivityIndicator size="large" color="#3B82F6" /><Text style={S.lT}>{t.carregando}</Text></View>);
  // Enquanto o banco não respondeu sobre o dia, carregamento NEUTRO — nunca a
  // faixa "Nenhuma liquidação aberta". Relato do Julio, 09/11/2026: ao voltar
  // de outro app a faixa piscava com o dia aberto. Ver `estadoLiquidacao`.
  if (!liqId && !isViz && liqCtx.estadoLiquidacao === 'verificando') {
    return (<View style={S.lW}><ActivityIndicator size="large" color="#3B82F6" /><Text style={S.lT}>{t.carregando}</Text></View>);
  }

return (
    <View style={S.c}>
      <LegendaCoresModal
        visible={modalLegendaVisible}
        onClose={() => setModalLegendaVisible(false)}
        dataReferencia={fmtData(dataLiq)}
        t={t}
      />

      {isViz && (<View style={S.vizBanner}><View style={S.vizBannerContent}><Ionicons name="alert-circle" size={20} color="#D97706" /><View style={S.vizBannerTexts}><Text style={S.vizBannerTitle}>{t.modoVisualizacao}</Text><Text style={S.vizBannerDesc}>{t.modoVisualizacaoDesc} {fmtData(dataLiq)}</Text></View></View></View>)}
      
      {/* Banner de liquidação fechada quando não há liqId */}
      {/* "Não há dia aberto" só quando o BANCO disse isso. Consulta que falhou
          não é resposta: aí a faixa diz que não deu para verificar. */}
      {!liqId && !isViz && liqCtx.estadoLiquidacao === 'ok' && (
        <View style={S.semLiqBanner}>
          <Text style={S.semLiqIcon}>🔒</Text>
          <View style={S.semLiqTexts}>
            <Text style={S.semLiqTitle}>{t.semLiquidacaoAberta}</Text>
            <Text style={S.semLiqDesc}>{t.abrirLiquidacao}</Text>
          </View>
        </View>
      )}
      {!liqId && !isViz && liqCtx.estadoLiquidacao === 'erro' && (
        <TouchableOpacity style={S.semLiqBanner} onPress={() => { void liqCtx.recarregarTudo(); }} activeOpacity={0.8}>
          <Text style={S.semLiqIcon}>📶</Text>
          <View style={S.semLiqTexts}>
            <Text style={S.semLiqTitle}>{lang === 'es' ? 'No fue posible verificar el día' : 'Não foi possível verificar o dia'}</Text>
            <Text style={S.semLiqDesc}>{lang === 'es' ? 'Toque para intentar de nuevo' : 'Toque para tentar de novo'}</Text>
          </View>
        </TouchableOpacity>
      )}
      
      {/* ═══════════════════════════════════════════════════════════════════════
          NOVO HEADER REDESENHADO
          ═══════════════════════════════════════════════════════════════════════ */}
      
      {/* Linha 1: Título */}
      <View style={S.newHeader}>
        <Text style={S.newTitle}>{t.titulo || 'Clientes'}</Text>
        <View style={S.filterRight}>
          {/* Sincronizar — pedido direto do campo. Mudanças feitas pelo admin
              (reabertura, fechamento, autorização) chegam com um toque, sem
              precisar sair e entrar do app. Azul para não se perder entre os
              ícones cinzas: é ação, não configuração. */}
          <TouchableOpacity
            style={S.syncBtn}
            onPress={onRefresh}
            disabled={refreshing || revalidando}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={lang === 'es' ? 'Sincronizar' : 'Sincronizar'}
          >
            {refreshing || revalidando ? (
              <ActivityIndicator size="small" color="#2563EB" />
            ) : (
              <Ionicons name="sync-outline" size={20} color="#2563EB" />
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={S.filterBtn}
            onPress={alternarCompacto}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={compacto
              ? (lang === 'es' ? 'Lista detallada' : 'Lista detalhada')
              : (lang === 'es' ? 'Lista compacta' : 'Lista compacta')}
          >
            {/* Mostra a AÇÃO, não o estado: detalhado exibe as setas para
                dentro ("compactar"), compacto exibe as setas para fora.
                Diagonal de propósito — é a única forma diagonal da barra, e
                não se confunde com as linhas do filtro nem com o círculo da
                ajuda, que ficam ao lado. */}
            <Ionicons
              name={compacto ? 'expand-outline' : 'contract-outline'}
              size={20}
              color={compacto ? '#2563EB' : '#374151'}
            />
          </TouchableOpacity>
          <TouchableOpacity style={S.filterBtn} onPress={openDrawer} activeOpacity={0.7}>
            <Ionicons name="options-outline" size={20} color="#374151" />
            {temFiltroAtivo && <View style={S.filterDot} />}
          </TouchableOpacity>
          <TouchableOpacity style={S.helpBtn} onPress={() => setModalLegendaVisible(true)} activeOpacity={0.7}>
            <Ionicons name="help-circle-outline" size={20} color="#9CA3AF" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Linha 2: Barra de Busca */}
      <View style={S.searchRow}>
        <View style={S.searchBox}>
          <Ionicons name="search-outline" size={18} color="#9CA3AF" />
          <TextInput 
            style={S.searchInput} 
            placeholder={t.buscar} 
            placeholderTextColor="#9CA3AF" 
            value={busca} 
            onChangeText={setBusca}
          />
          {busca.length > 0 && (
            <TouchableOpacity onPress={() => setBusca('')} activeOpacity={0.7}>
              <Ionicons name="close-circle" size={18} color="#9CA3AF" />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Linha 3: Controle Segmentado */}
      <View style={S.segmentRow}>
        <View style={S.segmentGroup}>
          {/* Liquidação */}
          <TouchableOpacity
            style={[S.segmentBtn, tab === 'liquidacao' && filtro !== 'pagas' && S.segmentBtnActive]}
            onPress={() => { if (liqId) { tabManualRef.current = true; setTab('liquidacao'); setFiltro('todos'); } }}
            activeOpacity={0.7}
            disabled={!liqId}
          >
            <Ionicons name="receipt-outline" size={14} color={tab === 'liquidacao' && filtro !== 'pagas' ? '#fff' : (liqId ? '#374151' : '#9CA3AF')} />
            <Text style={[S.segmentBtnText, tab === 'liquidacao' && filtro !== 'pagas' && S.segmentBtnTextActive, !liqId && { color: '#9CA3AF' }]}>
              {lang === 'es' ? 'Liquidación' : 'Liquidação'} {liqId ? cntTotal : ''}
            </Text>
          </TouchableOpacity>

          {/* Pagos */}
          <TouchableOpacity
            style={[S.segmentBtn, tab === 'liquidacao' && filtro === 'pagas' && S.segmentBtnActivePagos]}
            onPress={() => { if (liqId && cntPagas > 0) { tabManualRef.current = true; setTab('liquidacao'); setFiltro('pagas'); } }}
            activeOpacity={0.7}
            disabled={!liqId || cntPagas === 0}
          >
            <Ionicons name="checkmark-circle-outline" size={14} color={tab === 'liquidacao' && filtro === 'pagas' ? '#fff' : (cntPagas > 0 ? '#10B981' : '#9CA3AF')} />
            <Text style={[S.segmentBtnText, tab === 'liquidacao' && filtro === 'pagas' && S.segmentBtnTextActive, cntPagas === 0 && { color: '#9CA3AF' }]}>
              {lang === 'es' ? 'Pagados' : 'Pagos'} {cntPagas > 0 ? cntPagas : ''}
            </Text>
          </TouchableOpacity>

          {/* Todos */}
          <TouchableOpacity
            style={[S.segmentBtn, tab === 'todos' && S.segmentBtnActiveTodos]}
            onPress={() => { tabManualRef.current = true; setTab('todos'); }}
            activeOpacity={0.7}
          >
            <Ionicons name="people-outline" size={14} color={tab === 'todos' ? '#fff' : '#374151'} />
            <Text style={[S.segmentBtnText, tab === 'todos' && S.segmentBtnTextActive]}>
              {/* `todosFilt`, nao `todosList`: o badge tem de ser o numero de
                  cards que a aba mostra, como os outros dois ja sao. Medido na
                  Madrid em 26/10/2026: 49 clientes com algum emprestimo e 29
                  com emprestimo ativo — com "Ativos" marcado a tela listava 29
                  e o botao dizia 49. */}
              {lang === 'es' ? 'Todos' : 'Todos'} {todosFilt.length > 0 ? todosFilt.length : ''}
            </Text>
          </TouchableOpacity>
        </View>

      </View>

      {/* ═══════════════════════════════════════════════════════════════════════
          DRAWER LATERAL DE FILTROS
          ═══════════════════════════════════════════════════════════════════════ */}
      <FiltrosDrawer
        visible={drawerVisible}
        drawerAnim={drawerAnim}
        drawerWidth={DRAWER_WIDTH}
        onClose={closeDrawer}
        onLimpar={() => {
          setFiltro('todos');
          setFiltroVencimento('todos');
          setFiltroTipo('todos');
          setFiltroStatus('todos');
          setFiltroFrequencia('todos');
          // ⚠ O dia da semana faltava aqui, e era o relato do Julio em
          // 07/11/2026: "ao clicar em Limpar, o dia continua marcado e a lista
          // permanece mostrando apenas clientes semanais".
          //
          // Ele mora numa TRILHA SEPARADA do drawer — os chips S-T-Q-Q-S-S-D
          // aparecem na tela, nao dentro dos filtros —, e por isso escapou de
          // uma lista que, de resto, esta completa. Botao de limpar tem de
          // zerar TODO estado que filtra, nao so o que esta desenhado ao lado
          // dele.
          setFiltroDiaSemana(null);
          setOcultarLiquidacao(false);
        }}
        filtroVencimento={filtroVencimento}
        setFiltroVencimento={setFiltroVencimento}
        cntVencTodos={cntVencTodos}
        cntVencDia={cntVencDia}
        cntVencAtrasados={cntVencAtrasados}
        temFiltroAtivo={temFiltroAtivo}
        lang={lang}
        tab={tab}
        ord={ord}
        setOrd={setOrd}
        filtro={filtro}
        setFiltro={setFiltro}
        cntTotal={cntTotal}
        cntAtraso={cntAtraso}
        cntPagas={cntPagas}
        filtroTipo={filtroTipo}
        setFiltroTipo={setFiltroTipo}
        filtroStatus={filtroStatus}
        setFiltroStatus={setFiltroStatus}
        filtroFrequencia={filtroFrequencia}
        setFiltroFrequencia={setFiltroFrequencia}
        ocultarLiquidacao={ocultarLiquidacao}
        setOcultarLiquidacao={setOcultarLiquidacao}
        liqId={liqId}
        clientesLiqIdsCount={clientesLiqIds.size}
        todosList={todosList}
        ordemRotaMap={ordemRotaMap}
        onReordenar={(lista) => {
          setListaReordenar(lista);
          setModoReordenar(true);
        }}
        t={t}
      />
      {/* Recarga em segundo plano: a lista continua na tela e utilizável; esta
          faixa fina é o único sinal de que os dados estão sendo conferidos. */}
      {(tab === 'liquidacao' ? revalidando : (loadTodos && todosList.length > 0)) && (
        <View style={S.faixaAtualizando}>
          <ActivityIndicator size="small" color="#2563EB" />
          <Text style={S.faixaAtualizandoTx}>{lang === 'es' ? 'Actualizando…' : 'Atualizando…'}</Text>
        </View>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════
          LISTAS — ambas sempre montadas, visibilidade via display
          ═══════════════════════════════════════════════════════════════════════ */}

      {/* Lista Liquidação (colapsada quando inativa, mas sempre montada) */}
      <View style={tab === 'liquidacao' ? { flex: 1 } : { height: 0, overflow: 'hidden' }}>
        {filtered.length === 0 ? (
          <View style={[S.em, { justifyContent: 'center' }]}>
            <Ionicons name="document-text-outline" size={48} color="#9CA3AF" />
            <Text style={S.emT}>{t.semClientes}</Text>
            <TouchableOpacity
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#EFF6FF', paddingVertical: 14, paddingHorizontal: 24, borderRadius: 12, marginTop: 20, borderWidth: 1, borderColor: '#BFDBFE' }}
              onPress={() => setShowProximosDias(true)}
              activeOpacity={0.7}
            >
              <Ionicons name="calendar-outline" size={18} color="#2563EB" />
              <Text style={{ fontSize: 14, fontWeight: '600', color: '#2563EB' }}>
                {lang === 'es' ? 'Próximos días' : 'Próximos dias'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <FlatList
              ref={flatListLiqRef}
              ListHeaderComponent={breadcrumbDias}
              data={filtered}
              keyExtractor={(item) => item.key}
              // ── Virtualização ──
              // Sem estas props o FlatList monta muito mais linhas do que cabe
              // na tela e mantém todas vivas. Num aparelho antigo é a diferença
              // entre rolar liso e engasgar.
              removeClippedSubviews
              initialNumToRender={8}
              maxToRenderPerBatch={8}
              updateCellsBatchingPeriod={60}
              windowSize={7}
              renderItem={({ item }: { item: ItemLista }) => {
                if (filtro === 'pagas') {
                  // Hora do PRIMEIRO pagamento das contas DESTE card — a mesma
                  // que ordena a lista, senão a sequência exibida não bate com
                  // as horas. Varre o pagMap pelas parcelas dos empréstimos do
                  // item (não pela parcela_id do card: quando o empréstimo tem
                  // parcela paga + pendente, o card guarda a PENDENTE e o
                  // pagMap, chaveado por parcela, não acharia a data).
                  const empsDoItem = new Set(item.emprestimos.map(x => x.emprestimo_id));
                  // `null as string | null`, e nao `: string | null = null`: a
                  // atribuicao acontece dentro do callback do forEach, que o
                  // TypeScript nao rastreia -- com a anotacao normal ele
                  // estreita para `never` logo abaixo.
                  let dtSrc = null as string | null;
                  let dtSrcMs = Infinity;
                  pagMap.forEach((p, parcelaId) => {
                    const eid = empDaParcela.get(parcelaId);
                    if (!eid || !empsDoItem.has(eid) || !p.data_pagamento) return;
                    const ms = new Date(p.data_pagamento).getTime();
                    if (!isNaN(ms) && ms < dtSrcMs) { dtSrcMs = ms; dtSrc = p.data_pagamento; }
                  });
                  // ⚠ A DATA DO CABEÇALHO É A DA LIQUIDAÇÃO, NÃO O RELÓGIO.
                  //
                  // O `data_pagamento` que a RPC devolve é `MAX(pp.created_at)`
                  // — o instante em que o lançamento foi REGISTRADO, não o dia
                  // a que ele pertence. Numa liquidação retroativa os dois
                  // divergem, e era o relógio que estava na tela: o cabeçalho
                  // dizia "Pago: 04/11 · 18:09" numa lista que é inteira do dia
                  // 30/10 (andrÉ vinicius, rota 2.2 Pegassus, medido em
                  // 06/11/2026 — a liquidação ABERTA da rota é 30/10 e os
                  // pagamentos têm `data_pagamento` 2026-10-30).
                  // Ver "A liquidação é a régua do tempo" no CLAUDE.md.
                  //
                  // Os DOIS eixos ficam visíveis e nomeados, como já se faz em
                  // `financeiro`: primeiro o dia operacional, e o instante do
                  // lançamento só quando cai em outro dia — aí ele vem com a
                  // palavra "lançado", para ninguém ler como data do pagamento.
                  const fmtDtPag = dtSrc ? (() => {
                    const temHora = dtSrc.includes('T') || dtSrc.includes('+') || dtSrc.length > 10;
                    const diaOperacional = dataLiq ? diaMes(dataLiq) : null;
                    if (!temHora) {
                      const [, m, day] = dtSrc.split('-');
                      return diaOperacional || `${day}/${m}`;
                    }
                    const d = new Date(dtSrc);
                    if (!diaOperacional) return `${diaMes(d)} · ${hora(d)}`;
                    return chaveData(d) === dataLiq
                      ? `${diaOperacional} · ${hora(d)}`
                      : `${diaOperacional} · ${lang === 'es' ? 'registrado' : 'lançado'} ${diaMes(d)} ${hora(d)}`;
                  })() : null;
                  return (
                    <View>
                      {fmtDtPag && (
                        <View style={S.pagDateHeader}>
                          <Ionicons name="time-outline" size={12} color="#374151" />
                          <Text style={S.pagDateText}>{lang === 'es' ? 'Pagado' : 'Pago'}: {fmtDtPag}</Text>
                        </View>
                      )}
                      {renderCard(item)}
                    </View>
                  );
                }
                return renderCard(item);
              }}
              style={S.ls}
              contentContainerStyle={S.lsI}
              refreshControl={!isViz ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
              showsVerticalScrollIndicator={false}
              onScrollBeginDrag={() => { setShowFiltroTipo(false); setShowFiltroStatus(false); }}
              ListFooterComponent={
                <View style={{ paddingBottom: 90 }}>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#EFF6FF', paddingVertical: 14, borderRadius: 12, marginTop: 8, borderWidth: 1, borderColor: '#BFDBFE' }}
                    onPress={() => setShowProximosDias(true)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="calendar-outline" size={18} color="#2563EB" />
                    <Text style={{ fontSize: 14, fontWeight: '600', color: '#2563EB' }}>
                      {lang === 'es' ? 'Próximos días' : 'Próximos dias'}
                    </Text>
                  </TouchableOpacity>
                </View>
              }
              viewabilityConfig={{ itemVisiblePercentThreshold: 50 }}
              onScrollToIndexFailed={(info) => {
                setTimeout(() => {
                  if (flatListLiqRef.current && info.index < filtered.length) {
                    flatListLiqRef.current.scrollToIndex({ index: info.index, animated: false });
                  }
                }, 100);
              }}
            />
            {ord === 'nome' && filtered.length > 10 && (
              <AlphabetSidebar data={filtered} flatRef={flatListLiqRef} activeLetter={activeLetterLiq} setActive={setActiveLetterLiq} />
            )}
            {activeLetterLiq && (
              <View style={S.alphaIndicator}><Text style={S.alphaIndicatorText}>{activeLetterLiq}</Text></View>
            )}
          </View>
        )}
      </View>

      {/* Lista Todos (colapsada quando inativa, mas sempre montada) */}
      <View style={tab === 'todos' ? { flex: 1 } : { height: 0, overflow: 'hidden' }}>
        {loadTodos && todosList.length === 0 ? (
          <Carregando texto={lang === 'es' ? 'Cargando clientes…' : 'Carregando clientes…'} />
        ) : todosFilt.length === 0 ? (
          <View style={S.em}><Ionicons name="document-text-outline" size={48} color="#9CA3AF" /><Text style={S.emT}>{t.semClientes}</Text></View>
        ) : (
          <View style={{ flex: 1 }}>
            <FlatList
              ref={flatListTodosRef}
              data={todosFilt}
              keyExtractor={(item) => item.id}
              // ── Virtualização ──
              // Sem estas props o FlatList monta muito mais linhas do que cabe
              // na tela e mantém todas vivas. Num aparelho antigo é a diferença
              // entre rolar liso e engasgar.
              removeClippedSubviews
              initialNumToRender={8}
              maxToRenderPerBatch={8}
              updateCellsBatchingPeriod={60}
              windowSize={7}
              renderItem={({ item }) => renderTodos(item)}
              style={S.ls}
              contentContainerStyle={S.lsI}
              refreshControl={!isViz ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} /> : undefined}
              showsVerticalScrollIndicator={false}
              onScrollBeginDrag={() => { setShowFiltroTipo(false); setShowFiltroStatus(false); }}
              ListHeaderComponent={
                <>
                {breadcrumbDias}
                <View style={{ backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="people" size={16} color="#92400E" />
                  <Text style={{ fontSize: 13, fontWeight: '600', color: '#92400E', flex: 1 }}>
                    {lang === 'es' ? `Mostrando todos · ${todosFilt.length} clientes` : `Mostrando todos · ${todosFilt.length} clientes`}
                  </Text>
                  {/* Só faz sentido oferecer "Voltar" se existir uma liquidação
                      selecionada para onde voltar. Sem seleção, a aba Liquidação
                      está desabilitada e o toque não levava a lugar nenhum. */}
                  {temSelecaoLiq && (
                    <TouchableOpacity
                      onPress={() => { tabManualRef.current = true; setTab('liquidacao'); }}
                      activeOpacity={0.7}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: '#D97706' }}>
                        {lang === 'es' ? 'Volver' : 'Voltar'}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
                </>
              }
              ListFooterComponent={<View style={{ height: 90 }} />}
              viewabilityConfig={{ itemVisiblePercentThreshold: 50 }}
              onScrollToIndexFailed={(info) => {
                setTimeout(() => {
                  if (flatListTodosRef.current && info.index < todosFilt.length) {
                    flatListTodosRef.current.scrollToIndex({ index: info.index, animated: false });
                  }
                }, 100);
              }}
            />
            {todosFilt.length > 10 && (
              <AlphabetSidebar data={todosFilt} flatRef={flatListTodosRef} activeLetter={activeLetterTodos} setActive={setActiveLetterTodos} />
            )}
            {activeLetterTodos && (
              <View style={S.alphaIndicator}><Text style={S.alphaIndicatorText}>{activeLetterTodos}</Text></View>
            )}
          </View>
        )}
      </View>

      {/* MODAL PARCELAS */}
      <ParcelasModal
        visible={modalParcelasVisible}
        onClose={() => setModalParcelasVisible(false)}
        clienteModal={clienteModal}
        parcelasModal={parcelasModal}
        loadingParcelas={loadingParcelas}
        creditoDisponivel={creditoDisponivel}
        liqId={liqId}
        isViz={isViz}
        isClientePago={clienteModal ? clientesPagosNaLiq.has(clienteModal.id) : false}
        // O Pagar desta tela abre o MESMO menu de pagamento do card. Fecha a
        // lista antes: no Android, modal aberto por cima de outro renderiza
        // ATRÁS dele (mesma nota do estorno).
        onPagar={(p) => {
          setModalParcelasVisible(false);
          abrirPagamento(p, clienteModal || undefined);
        }}
        onEstornar={abrirEstorno}
        emprestimo={emprestimoResumoModal}
        jaRenovado={jaRenovadoModal}
        suspenso={clienteSuspensoModal}
        onRenovar={clienteModal ? () => {
          // Mesmo destino do Renovar do card (aba Pagos).
          setModalParcelasVisible(false);
          const nav = navigation.getParent() || navigation;
          nav.navigate('NovoCliente', { dataLiq,
            clienteExistente: { id: clienteModal.id, nome: clienteModal.nome, telefone_celular: telefoneModal || '' },
          });
        } : undefined}
        onAbrirFicha={clienteModal ? () => {
          setModalParcelasVisible(false);
          const nav = navigation.getParent() || navigation;
          nav.navigate('FichaEmprestimo', { emprestimoId: clienteModal.emprestimo_id });
        } : undefined}
        pagamentosDetalhados={pagamentosDetalhados}
        lang={lang}
        trabalhaDomingo={trabalhaDomingo}
        feriados={feriadosRota}
        dataOperacional={dataOperacionalTela}
        t={t}
      />

      {/* MODAL PAGAMENTO - COM CRÉDITO E VALIDAÇÕES */}
      {/* O recibo abre DEPOIS de o dinheiro estar gravado. Fechar sem
          compartilhar não desfaz nada — é comprovante, não etapa. */}
      <ReciboPagamento
        visible={!!reciboDados}
        dados={reciboDados}
        idioma={lang}
        onClose={() => setReciboDados(null)}
      />

      <MenuPagamento
        visible={menuPagamentoVisible}
        onClose={() => setMenuPagamentoVisible(false)}
        parcela={parcelaPagamento}
        clienteNome={dadosPagamento?.cliente_nome || clienteModal?.nome || ''}
        totalParcelas={dadosPagamento?.total_parcelas || parcelasModal.length || 0}
        saldoEmprestimo={Number(clienteModal?.saldo_emprestimo || 0)}
        creditoDisponivel={Number(dadosPagamento?.credito_disponivel || 0)}
        mostrarCredito={trabalhaCredito}
        quitacao={quitacaoInfo}
        pagamentosParciais={pagamentosParciaisPag}
        onPagarValor={acaoPagarValor}
        onUsarCredito={acaoUsarCredito}
        onPagarMultiplas={acaoPagarMultiplas}
        onQuitarEmprestimo={acaoQuitarEmprestimo}
        processando={processando}
        valorTotalEmprestimo={Number(emprestimoInfoPag?.valor_total || 0)}
        t={t}
      />

      <ConfirmModal
        visible={confirmModal.visible}
        titulo={confirmModal.titulo}
        mensagem={confirmModal.mensagem}
        detalhes={confirmModal.detalhes}
        aviso={confirmModal.aviso}
        textoCancelar={t.cancelar || 'Cancelar'}
        textoConfirmar={t.confirmar || 'Confirmar'}
        corConfirmar={confirmModal.corConfirmar}
        onCancelar={() => { setConfirmModal(c => ({ ...c, visible: false })); setMenuPagamentoVisible(true); }}
        onConfirmar={confirmModal.onConfirmar}
      />

      <PagarMultiplasModal
        visible={multiplasVisible}
        onClose={() => setMultiplasVisible(false)}
        clienteNome={clienteModal?.nome || ''}
        totalParcelas={dadosPagamento?.total_parcelas || multiplasParcelas.length || 0}
        parcelas={multiplasParcelas}
        parcelaAtualId={parcelaPagamento?.parcela_id || ''}
        creditoDisponivel={Number(dadosPagamento?.credito_disponivel || 0)}
        mostrarCredito={trabalhaCredito}
        saldoEmprestimo={Number(clienteModal?.saldo_emprestimo || 0)}
        totalPagoEmprestimo={Number(emprestimoInfoPag?.total_pago || 0)}
        valorTotalEmprestimo={Number(emprestimoInfoPag?.valor_total || 0)}
        processando={processando}
        onConfirmar={handleMultiplasConfirmar}
        t={t}
      />

      <ValorLivreModal
        visible={valorLivreVisible}
        onClose={() => setValorLivreVisible(false)}
        parcelaNumero={parcelaPagamento?.numero_parcela || 0}
        clienteNome={clienteModal?.nome || ''}
        saldoEmprestimo={Number(clienteModal?.saldo_emprestimo || 0)}
        totalPagoEmprestimo={Number(emprestimoInfoPag?.total_pago || 0)}
        valorTotalEmprestimo={Number(emprestimoInfoPag?.valor_total || 0)}
        processando={processando}
        onConfirmar={handleValorLivreConfirmar}
        t={t}
      />

      <PagamentoModal
        visible={modalPagamentoVisible}
        onClose={() => setModalPagamentoVisible(false)}
        parcelaPagamento={parcelaPagamento}
        clienteModal={clienteModal}
        dadosPagamento={dadosPagamento}
        parcelasModalLength={parcelasModal.length}
        loadingDadosPagamento={loadingDadosPagamento}
        valorPagamento={valorPagamento}
        setValorPagamento={setValorPagamento}
        usarCredito={usarCredito}
        setUsarCredito={setUsarCredito}
        formaPagamento={formaPagamento}
        setFormaPagamento={setFormaPagamento}
        gpsStatus={gpsStatus}
        processando={processando}
        onIrProximaParcela={irParaProximaParcela}
        onRegistrarPagamento={registrarPagamento}
        emprestimoInfo={emprestimoInfoPag}
        pagamentosParciais={pagamentosParciaisPag}
        t={t}
      />

      <EstornoModal
        visible={modalEstornoVisible}
        onClose={() => setModalEstornoVisible(false)}
        parcela={parcelaEstorno}
        clienteNome={clienteModal?.nome || ''}
        motivoEstorno={motivoEstorno}
        setMotivoEstorno={setMotivoEstorno}
        processando={processando}
        onConfirmar={confirmarEstorno}
        recebimentos={recebimentosEstorno}
        operacaoEscolhida={operacaoEstorno}
        setOperacaoEscolhida={setOperacaoEstorno}
        lang={lang}
        t={t}
      />

      {/* Modal Solicitação de Autorização de Estorno */}
       <AutorizacaoEstornoModal
        visible={modalAutorizacaoEstornoVisible}
        onClose={() => { setModalAutorizacaoEstornoVisible(false); setParcelaAguardandoAutorizacao(null); }}
        parcela={parcelaAguardandoAutorizacao}
        clienteNome={clienteModal?.nome || ''}
        motivo={motivoSolicitacaoEstorno}
        setMotivo={setMotivoSolicitacaoEstorno}
        enviando={enviandoSolicitacaoEstorno}
        onEnviar={enviarSolicitacaoEstorno}
        recebimentos={recebimentosEstorno}
        operacaoEscolhida={operacaoEstorno}
        setOperacaoEscolhida={setOperacaoEstorno}
        lang={lang}
        t={t}
      />


      {/* Modal Criar Nota via Long Press */}
      <ModalCriarNota
        visible={modalNotaVisible}
        onClose={() => { setModalNotaVisible(false); setNotaClienteId(null); setNotaClienteNome(null); setNotaEmprestimoId(null); }}
        onSalvar={() => { 
          setModalNotaVisible(false); setNotaClienteId(null); setNotaClienteNome(null); setNotaEmprestimoId(null);
          // Recarregar contagem de notas
          const ids = new Set<string>(); raw.forEach(r => ids.add(r.cliente_id)); todosList.forEach(c => ids.add(c.id));
          if (ids.size > 0) buscarNotasCountPorClientes(Array.from(ids), vendedor?.id).then(setNotasCountMap);
        }}
        rotaId={vendedor?.rota_id || ''}
        empresaId={vendedor?.empresa_id || ''}
        vendedorId={vendedor?.id || ''}
        autorNome={vendedor?.nome || ''}
        autorTipo="VENDEDOR"
        liquidacaoId={liqNotaId}
        liquidacaoStatus={liqCtx.liquidacaoAtual?.status || null}
        clienteId={notaClienteId}
        clienteNome={notaClienteNome}
        emprestimoId={notaEmprestimoId}
        /* ⚠ Aqui estava `new Date().toISOString().split('T')[0]`, que é o
           dia em UTC do aparelho: depois das 21h em São Paulo a nota nascia
           com a data de AMANHÃ. Medido em 08/11/2026 nas 121 notas da base:
           31 têm `data_referencia` POSTERIOR ao dia da liquidação, ZERO
           anterior, e ZERO posterior ao dia em UTC — a mesma identidade que
           entregou o bug da autorização de abertura em 04/11.
           `dataLiq` é o dia operacional, que é a régua do sistema.
           Desde 22/11/2026 é `dataNota`, o dia da MESMA liquidação de
           `liqNotaId`. */
        dataReferencia={dataNota}
        obsLocal="Cliente"
        lang={lang}
        coords={coords}
      />

      {/* Modal Lista Notas do Cliente */}
      <ModalNotasLista
        visible={modalNotasClienteVisible}
        onClose={() => { 
          setModalNotasClienteVisible(false); setNotasClienteId(null); setNotasClienteNome(null);
          const ids = new Set<string>(); raw.forEach(r => ids.add(r.cliente_id)); todosList.forEach(c => ids.add(c.id));
          if (ids.size > 0) buscarNotasCountPorClientes(Array.from(ids), vendedor?.id).then(setNotasCountMap);
        }}
        rotaId={vendedor?.rota_id || ''}
        empresaId={vendedor?.empresa_id || ''}
        vendedorId={vendedor?.id || ''}
        autorNome={vendedor?.nome || ''}
        autorTipo="VENDEDOR"
        liquidacaoId={liqNotaId}
        liquidacaoStatus={liqCtx.liquidacaoAtual?.status || null}
        dataNovaNota={dataNota}
        clienteId={notasClienteId}
        clienteNome={notasClienteNome}
        lang={lang}
        coords={coords}
        permitirCriar={!!(liqId && ['ABERTO', 'ABERTA', 'REABERTO', 'REABERTA'].includes(liqCtx.liquidacaoAtual?.status || ''))}
        obsLocalPadrao="Cliente"
      />

      {/* Modal Detalhes do Cliente */}
      <ClienteDetalhesModal
        visible={modalDetalhesVisible}
        onClose={() => { setModalDetalhesVisible(false); setDetalhesCliente(null); }}
        cliente={detalhesCliente}
        lang={lang}
        onNovoEmprestimo={(cli) => {
          // Mesmo fluxo do onNovoEmprestimo do ClienteCardTodos
          const confirmar = () => { 
            const nav = navigation.getParent() || navigation; 
            nav.navigate('NovoCliente', { dataLiq, 
              clienteExistente: { 
                id: cli.id, 
                nome: cli.nome, 
                telefone_celular: (cli as any).telefone_celular || '' 
              } 
            }); 
          };
          if (Platform.OS === 'web') { 
            if (window.confirm(t.confirmarNovoEmprestimo)) confirmar(); 
          } else { 
            Alert.alert(t.novoEmprestimo, t.confirmarNovoEmprestimo, [
              { text: t.nao, style: 'cancel' }, 
              { text: t.sim, onPress: confirmar }
            ]); 
          }
        }}
        onAlterarSolicitacaoRenovacao={async (cli, solicId, empQuitadoId, valorSolic, statusSolic) => {
          // Busca os termos exatamente como o vendedor pediu (persistidos em
          // renovacoes_pendentes no momento do bloqueio), não os do empréstimo
          // antigo quitado — é isso que preserva a data que ele escolheu.
          const { data: sa } = await supabase
            .from('solicitacoes_autorizacao')
            .select('renovacao_pendente_id')
            .eq('id', solicId)
            .single();

          let termos: any = null;
          if (sa?.renovacao_pendente_id) {
            const { data: rp } = await supabase.rpc('fn_buscar_detalhes_renovacao_pendente', {
              p_renovacao_pendente_id: sa.renovacao_pendente_id,
            });
            termos = Array.isArray(rp) ? rp[0] : rp;
          }

          const nav = navigation.getParent() || navigation;
          nav.navigate('NovoCliente', { dataLiq,
            clienteExistente: { id: cli.id, nome: cli.nome, telefone_celular: (cli as any).telefone_celular },
            solicitacaoRenovacao: {
              solic_id: solicId,
              // APROVADO trava valor e taxa no formulário; PENDENTE deixa livre
              status: statusSolic,
              valor_principal: termos?.valor_aprovado ?? termos?.valor_principal ?? valorSolic,
              numero_parcelas: termos?.numero_parcelas || 10,
              taxa_juros: termos?.taxa_juros || 20,
              frequencia: termos?.frequencia || 'DIARIO',
              dia_semana_cobranca: termos?.dia_semana_cobranca ?? null,
              // ⚠ O PLURAL TAMBEM, senao a autorizacao perde os dias.
              //
              // Faltava `dias_semana_cobranca` nos dois handlers daqui.
              // `useBuscaDocumento` sempre repassou, e o formulario prefere o
              // plural quando ele vem preenchido — entao uma renovacao semanal
              // aprovada para terca E quinta, aberta pelo card, chegava com o
              // escalar e cobrava um dia so. O admin autorizou dois.
              dias_semana_cobranca: termos?.dias_semana_cobranca ?? null,
              dia_mes_cobranca: termos?.dia_mes_cobranca ?? null,
              dias_mes_cobranca: termos?.dias_mes_cobranca ?? null,
              iniciar_proximo_mes: termos?.iniciar_proximo_mes ?? false,
              data_primeiro_vencimento: termos?.data_primeiro_vencimento ?? null,
              observacoes_emprestimo: termos?.observacoes_emprestimo ?? null,
              microseguro_valor: termos?.microseguro_valor ?? null,
            },
          });
        }}
        onCancelarSolicitacaoRenovacao={async (solicId) => {
          await supabase
            .from('solicitacoes_autorizacao')
            .update({ status: 'CANCELADO', motivo_resolucao: 'Cancelado pelo vendedor', data_resolucao: new Date().toISOString() })
            .eq('id', solicId);
          setSolicitacoesRenovacaoMap(prev => { const m = new Map(prev); m.forEach((v, k) => { if (v.solic_id === solicId) m.delete(k); }); return m; });
          setModalDetalhesVisible(false);
          setTimeout(() => setModalDetalhesVisible(true), 100);
        }}
        onRenegociar={(cli, emp) => {
          // Mesmo fluxo do onRenegociar do ClienteCardTodos.
          //
          // ⚠ Uma via só. A via que CANCELAVA o empréstimo atual existiu por
          //    algumas horas em 12/11/2026 e saiu do app: ela servia para
          //    consertar empréstimo lançado errado, e conserto é operação de
          //    ADMIN. O vendedor não alcança um empréstimo de dias atrás, por
          //    causa da regra de dias retroativos — ele opera a liquidação
          //    que pode abrir, não o calendário.
          const nav = navigation.getParent() || navigation;
          nav.navigate('NovoCliente', { dataLiq,
            renegociacao: {
              emprestimo_id: emp.id,
              cliente_id: cli.id,
              cliente_nome: cli.nome,
              saldo_devedor: (emp as any).valor_saldo || 0,
              telefone_celular: (cli as any).telefone_celular || '',
              codigo_cliente: (cli as any).codigo_cliente,
            }
          });
        }}
      />

      {/* ⭐ Modal Não Pago */}
      {modalNaoPagoVisible && (
        <View style={S.naoPagoOverlay}>
          <View style={S.naoPagoModal}>
            <View style={S.naoPagoHeader}>
              <Text style={S.naoPagoTitle}>{lang === 'es' ? '✗ Registrar No Pago' : '✗ Registrar Não Pago'}</Text>
              <TouchableOpacity onPress={() => setModalNaoPagoVisible(false)} style={S.naoPagoClose}>
                <Text style={S.naoPagoCloseText}>✕</Text>
              </TouchableOpacity>
            </View>
            
            <View style={S.naoPagoBody}>
              <Text style={S.naoPagoCliente}>{naoPagoClienteInfo?.nome}</Text>
              <Text style={S.naoPagoParcela}>
                {lang === 'es' ? 'Cuota' : 'Parcela'} {naoPagoParcelaInfo?.numero_parcela} — $ {numeroBr(naoPagoParcelaInfo?.valor_parcela)}
              </Text>
              
              <Text style={S.naoPagoLabel}>{lang === 'es' ? 'Observación (opcional):' : 'Observação (opcional):'}</Text>
              <TextInput
                style={S.naoPagoInput}
                placeholder={lang === 'es' ? 'Motivo por el que no pagó...' : 'Motivo pelo qual não pagou...'}
                placeholderTextColor="#9CA3AF"
                value={naoPagoObservacao}
                onChangeText={setNaoPagoObservacao}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
              />
            </View>
            
            <View style={S.naoPagoFooter}>
              <TouchableOpacity 
                style={S.naoPagoBtnCancelar} 
                onPress={() => setModalNaoPagoVisible(false)}
                disabled={salvandoNaoPago}
              >
                <Text style={S.naoPagoBtnCancelarText}>{lang === 'es' ? 'Cancelar' : 'Cancelar'}</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={[S.naoPagoBtnConfirmar, salvandoNaoPago && { opacity: 0.6 }]} 
                onPress={registrarNaoPago}
                disabled={salvandoNaoPago}
              >
                {salvandoNaoPago ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Text style={S.naoPagoBtnConfirmarText}>{lang === 'es' ? 'Confirmar' : 'Confirmar'}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Modal Próximos Dias */}
      <ProximosDiasModal
        visible={showProximosDias}
        onClose={() => setShowProximosDias(false)}
        rotaId={rotaId}
        dataLiq={dataLiq}
        lang={lang}
      />

      {/* ═══ COBERTURA DO PROCESSAMENTO ═══
          Fica por ÚLTIMO no JSX de propósito: no React Native quem vem
          depois desenha em cima, e esta precisa cobrir inclusive os modais
          irmãos.

          Por que ela existe: os modais de pagamento já desabilitavam os
          próprios botões enquanto `processando`, mas eles FECHAM antes de o
          dia recarregar. O vendedor voltava para a lista — ainda velha, e
          clicável — e conseguia abrir o mesmo cliente e pagar de novo.
          Relato do campo em 15/10/2026.

          `pointerEvents: 'auto'` num `absoluteFill` é o que engole o toque;
          o visual é secundário. A `View` externa não tem `onPress` nenhum,
          então toque aqui não faz nada — que é o objetivo. */}
      {processando && (
        <View style={S.cobertura} pointerEvents="auto">
          <View style={S.coberturaCartao}>
            <ActivityIndicator size="large" color="#2563EB" />
            <Text style={S.coberturaTexto}>{t.processando}</Text>
            <Text style={S.coberturaAviso}>{t.aguardeNaoFeche}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

const S = StyleSheet.create({
  c: { flex: 1, backgroundColor: '#EEF2FF' },
  cobertura: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(17, 24, 39, 0.55)',
    justifyContent: 'center', alignItems: 'center',
    zIndex: 9999, elevation: 9999,
  },
  coberturaCartao: {
    backgroundColor: '#FFF', borderRadius: 16,
    paddingVertical: 28, paddingHorizontal: 36,
    alignItems: 'center', minWidth: 220,
  },
  coberturaTexto: { marginTop: 14, fontSize: 16, fontWeight: '700', color: '#1F2937' },
  coberturaAviso: { marginTop: 4, fontSize: 12, color: '#6B7280', textAlign: 'center' },
  lW: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#EEF2FF' },
  lT: { marginTop: 12, color: '#6B7280', fontSize: 14 },

  // Header
  newHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  newTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#1F2937',
  },

  // Controle segmentado
  segmentRow: { paddingHorizontal: 16, paddingBottom: 10 },
  segmentGroup: { flexDirection: 'row', backgroundColor: '#E5E7EB', borderRadius: 10, padding: 3 },
  segmentBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 8, borderRadius: 8, gap: 4 },
  segmentBtnActive: { backgroundColor: '#3B82F6', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.15, shadowRadius: 2, elevation: 2 },
  segmentBtnActivePagos: { backgroundColor: '#10B981', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.15, shadowRadius: 2, elevation: 2 },
  segmentBtnActiveTodos: { backgroundColor: '#D97706', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.15, shadowRadius: 2, elevation: 2 },
  segmentBtnText: { fontSize: 12, fontWeight: '600', color: '#374151' },
  segmentBtnTextActive: { color: '#fff' },


  // Search
  searchRow: {
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 44,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: '#1F2937',
    padding: 0,
  },

  // Filter buttons
  filterRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  syncBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  filterBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    position: 'relative',
  },
  filterDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFF',
  },
  helpBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },

  // Banner de visualização
  vizBanner: { backgroundColor: '#FEF3C7', paddingVertical: 10, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#FDE68A' },
  vizBannerContent: { flexDirection: 'row', alignItems: 'center' },
  vizBannerIcon: { fontSize: 16, marginRight: 10 },
  vizBannerTexts: { flex: 1 },
  vizBannerTitle: { fontSize: 13, fontWeight: '700', color: '#92400E' },
  vizBannerDesc: { fontSize: 11, color: '#B45309', marginTop: 1 },

  // Banner sem liquidação
  semLiqBanner: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FEF2F2', paddingVertical: 10, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: '#FECACA' },
  semLiqIcon: { fontSize: 18, marginRight: 10 },
  semLiqTexts: { flex: 1 },
  semLiqTitle: { fontSize: 13, fontWeight: '700', color: '#DC2626' },
  semLiqDesc: { fontSize: 11, color: '#B91C1C', marginTop: 1 },

  // Lista
  // Breadcrumb dos dias da semana, acima da listagem quando o filtro Semanal
  // está ligado.
  diasBc: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  diaBc: {
    flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 9,
    backgroundColor: '#F3F4F6', borderWidth: 1, borderColor: '#E5E7EB',
  },
  diaBcOn: { backgroundColor: '#4338CA', borderColor: '#4338CA' },
  diaBcOff: { backgroundColor: '#FAFAFA', borderColor: '#F3F4F6' },
  diaBcTx: { fontSize: 13, fontWeight: '700', color: '#374151' },
  diaBcTxOn: { color: '#fff', fontWeight: '800' },
  diaBcTxOff: { color: '#D1D5DB' },
  diaBcQtd: { fontSize: 9, fontWeight: '700', color: '#9CA3AF', marginTop: 1 },
  diaBcQtdOn: { color: 'rgba(255,255,255,0.8)' },

  ls: { flex: 1, marginTop: 10, zIndex: 1 },
  lsI: { paddingHorizontal: 16 },
  faixaAtualizando: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#EFF6FF', paddingVertical: 6 },
  faixaAtualizandoTx: { fontSize: 12, fontWeight: '600', color: '#2563EB' },

  // Empty state
  em: { alignItems: 'center', paddingTop: 60 },
  emI: { fontSize: 48, marginBottom: 12 },
  emT: { fontSize: 14, color: '#9CA3AF' },

  // Alphabet sidebar indicator
  alphaIndicator: { position: 'absolute', left: '50%', top: '45%', marginLeft: -30, marginTop: -30, width: 60, height: 60, borderRadius: 12, backgroundColor: 'rgba(59,130,246,0.9)', justifyContent: 'center', alignItems: 'center', zIndex: 200, pointerEvents: 'none' },
  alphaIndicatorText: { color: '#fff', fontSize: 28, fontWeight: '800' },

  // Data/hora pagamento (visão Pagos)
  pagDateHeader: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 2 },
  pagDateText: { fontSize: 11, fontWeight: '600', color: '#374151' },

  // ⭐ Modal Não Pago
  naoPagoOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
  },
  naoPagoModal: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    width: '90%',
    maxWidth: 400,
    overflow: 'hidden',
  },
  naoPagoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#6B7280',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  naoPagoTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFF',
  },
  naoPagoClose: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  naoPagoCloseText: {
    fontSize: 16,
    color: '#FFF',
    fontWeight: '600',
  },
  naoPagoBody: {
    padding: 16,
  },
  naoPagoCliente: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 4,
  },
  naoPagoParcela: {
    fontSize: 14,
    color: '#6B7280',
    marginBottom: 16,
  },
  naoPagoLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 8,
  },
  naoPagoInput: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#1F2937',
    minHeight: 80,
    backgroundColor: '#F9FAFB',
  },
  naoPagoFooter: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    paddingTop: 0,
  },
  naoPagoBtnCancelar: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    alignItems: 'center',
  },
  naoPagoBtnCancelarText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#6B7280',
  },
  naoPagoBtnConfirmar: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#6B7280',
    alignItems: 'center',
  },
  naoPagoBtnConfirmarText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFF',
  },
});