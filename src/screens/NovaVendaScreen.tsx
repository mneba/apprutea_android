import React, { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, TouchableOpacity, View } from 'react-native';
import { Text } from '../components/texto';
import { AvisoDiaAntigo } from '../components/AvisoDiaAntigo';
import { amanha, textos } from '../constants/novaVendaConstants';
import { useAuth } from '../contexts/AuthContext';
import { useLiquidacaoContext } from '../contexts/LiquidacaoContext';
import { styles } from '../styles/novaVendaStyles';

// Hooks
import { useBuscaDocumento } from '../hooks/useBuscaDocumento';
import { useNovaVendaConfig } from '../hooks/useNovaVendaConfig';
import { useNovaVendaForm } from '../hooks/useNovaVendaForm';
import { useNovaVendaSubmit } from '../hooks/useNovaVendaSubmit';
import { supabase } from '../services/supabase';

// Componentes
import FormularioCliente from '../components/nova-venda/FormularioCliente';
import CarrosselFlexivel from '../components/nova-venda/CarrosselFlexivel';
import FormularioEmprestimo from '../components/nova-venda/FormularioEmprestimo';
import ModalBuscaDocumento from '../components/nova-venda/ModalBuscaDocumento';
import ModalResultado from '../components/nova-venda/ModalResultado';
import {
  ModalAlteracao,
  ModalCalendario,
  ModalDDI,
  ModalSegmento,
} from '../components/nova-venda/PickerModals';
import ResumoVenda from '../components/nova-venda/ResumoVenda';
import SecaoMicroseguro from '../components/nova-venda/SecaoMicroseguro';

// ============================================================
// TELA PRINCIPAL — NOVA VENDA
// ============================================================

export default function NovaVendaScreen({ navigation, route }: any) {
  const [carrosselFlexivelVisible, setCarrosselFlexivelVisible] = useState(false);
  const { vendedor } = useAuth();
  const liqCtx = useLiquidacaoContext();
  const lang = liqCtx.language;
  const t = textos[lang];

  // Data base da liquidação: route param → context → busca direta
  const dataLiqParam = route?.params?.dataLiq as string | undefined;
  const [dataLiqFetched, setDataLiqFetched] = React.useState<string | undefined>(undefined);

  React.useEffect(() => {
    if (!dataLiqParam && !liqCtx.liquidacaoAtual && vendedor?.rota_id) {
      (async () => {
        const { data } = await supabase
          .from('liquidacoes_diarias')
          .select('data_liquidacao, data_abertura')
          .eq('rota_id', vendedor.rota_id)
          .in('status', ['ABERTO', 'ABERTA', 'REABERTO'])
          .order('data_abertura', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data) {
          const dt = data.data_liquidacao || data.data_abertura?.split('T')[0];
          if (dt) setDataLiqFetched(dt);
        }
      })();
    }
  }, [dataLiqParam, liqCtx.liquidacaoAtual, vendedor?.rota_id]);

  const dataLiquidacaoBase: string | undefined =
    dataLiqParam ||
    liqCtx.dataVisualizacao ||
    (liqCtx.liquidacaoAtual as any)?.data_liquidacao ||
    (liqCtx.liquidacaoAtual as any)?.data_abertura?.split('T')[0] ||
    dataLiqFetched ||
    undefined;
  const dataOperacional: string | undefined = dataLiquidacaoBase || undefined;

  const clienteExistente = route?.params?.clienteExistente || null;
  const renegociacao = route?.params?.renegociacao || null;
  const isRenegociacao = !!renegociacao;
  const vendaPendenteParam = route?.params?.vendaPendente || null;
  // ⭐ Solicitação de renovação pendente — pré-preenche o formulário com os dados da solicitação
  const solicitacaoRenovacaoParam = route?.params?.solicitacaoRenovacao || null;

  // -----------------------------------------------------------
  // HOOKS
  // -----------------------------------------------------------
  const form = useNovaVendaForm({ clienteExistente, renegociacao, isRenegociacao, solicitacaoRenovacao: solicitacaoRenovacaoParam, dataOperacional, t });

  const config = useNovaVendaConfig({
    vendedorId: vendedor?.id,
    rotaId: vendedor?.rota_id,
  });

  // Ajustar data default do 1º vencimento para dia seguinte à liquidação
  React.useEffect(() => {
    if (dataLiquidacaoBase && !clienteExistente && !renegociacao) {
      form.setDataPrimeiroVencimento(amanha(dataLiquidacaoBase));
    }
  }, [dataLiquidacaoBase]);

  const buscaDoc = useBuscaDocumento({
    vendedor,
    clienteExistente,
    renegociacao,
    isRenegociacao,
    vendaPendenteParam,
    solicitacaoRenovacaoParam,
    lang,
    navigation,
    dataOperacional,
    formSetters: {
      setNome: form.setNome,
      setDocumento: form.setDocumento,
      setTelefoneCelular: form.setTelefoneCelular,
      setTelefoneFixo: form.setTelefoneFixo,
      setEmail: form.setEmail,
      setEndereco: form.setEndereco,
      setEnderecoComercial: form.setEnderecoComercial,
      setSegmentoId: form.setSegmentoId,
      setSegmentoNome: form.setSegmentoNome,
      setFotoCliente: form.setFotoCliente,
      setObservacoesCliente: form.setObservacoesCliente,
      setValorEmprestimo: form.setValorEmprestimo,
      setNumeroParcelas: form.setNumeroParcelas,
      setTaxaJuros: form.setTaxaJuros,
      setTaxaJurosPersonalizada: form.setTaxaJurosPersonalizada,
      setFrequencia: form.setFrequencia,
      setDataPrimeiroVencimento: form.setDataPrimeiroVencimento,
      setDiaSemanaPagamento: form.setDiaSemanaPagamento,
      setDiasSemanaPagamento: form.setDiasSemanaPagamento,
      setDiaMesPagamento: form.setDiaMesPagamento,
      setDiasMesFlexivel: form.setDiasMesFlexivel,
      setIniciarProximoMes: form.setIniciarProximoMes,
      setObservacoesEmprestimo: form.setObservacoesEmprestimo,
      setValorMicroseguro: form.setValorMicroseguro,
      setClienteExpanded: form.setClienteExpanded,
    },
  });

  // Renovação APROVADA: o valor aprovado é TETO (pedido do cliente,
  // 19/11/2026). Chega por dois caminhos — o card do cliente (param) e a
  // busca por documento —, e os dois carregam o aprovado em `valor_principal`.
  const tetoRenovacao: number | null = form.isRenovacaoAprovada
    ? (Number(solicitacaoRenovacaoParam?.valor_principal) || null)
    : buscaDoc.renovacaoAprovadaTravada
      ? (Number(buscaDoc.solicitacaoRenovacaoDetectada?.valor_principal) || null)
      : null;

  const submit = useNovaVendaSubmit({
    vendedor,
    liqCtx,
    lang,
    t,
    navigation,
    clienteExistente,
    renegociacao,
    isRenegociacao,
    clienteEncontradoId: buscaDoc.clienteEncontradoId,
    clienteEncontradoCodigo: buscaDoc.clienteEncontradoCodigo,
    tipoEmprestimoDetectado: buscaDoc.tipoEmprestimoDetectado,
    emprestimOrigemId: buscaDoc.emprestimOrigemId,
    vendaPendenteId: buscaDoc.vendaPendenteId,
    isVendaAprovadaTravada: buscaDoc.isVendaAprovadaTravada || form.isRenovacaoTravada || !!(buscaDoc.solicitacaoRenovacaoDetectada),
    tetoRenovacao,
    validarMaxVendas: config.validarMaxVendas,
    valorMaxVendas: config.valorMaxVendas,
    validarCamposComFeedback: form.validarCamposComFeedback,
    erroDocumentoAtual: form.erroDocumentoAtual,
    limparFormulario: form.limparFormulario,
  });

  // -----------------------------------------------------------
  // DERIVADOS
  // -----------------------------------------------------------
  // Termos definidos pelo administrador: trava valor e taxa. Cobre os dois
  // caminhos — venda aprovada, renovação aprovada detectada pelo documento e
  // renovação aprovada aberta pelo card do cliente.
  const termosAutorizados = buscaDoc.isVendaAprovadaTravada
    || buscaDoc.renovacaoAprovadaTravada
    || form.isRenovacaoAprovada;

  // Domingo só entra na lista se a rota trabalha nesse dia. Sem isso o
  // vendedor conseguia agendar um semanal no domingo numa rota que não roda
  // domingo, e as parcelas caíam num dia sem cobrança.
  const diasSemanaDisponiveis = React.useMemo(
    () => (config.trabalhaDomingo
      ? form.DIAS_SEMANA
      : form.DIAS_SEMANA.filter((d) => d.value !== '0')),
    [config.trabalhaDomingo, form.DIAS_SEMANA]
  );

  // Se a rota não trabalha domingo, domingo sai do conjunto — venha ele do
  // default antigo ou dos termos de uma solicitação. Sobrando nada, cai na
  // segunda: o Postgres também descarta domingo nessas rotas, e um conjunto
  // vazio ali degeneraria para o semanal de um dia sem ninguém avisar.
  React.useEffect(() => {
    if (config.trabalhaDomingo) return;
    if (!form.diasSemanaPagamento.includes(0)) return;
    const resto = form.diasSemanaPagamento.filter((d: number) => d !== 0);
    form.setDiasSemanaPagamento(resto.length > 0 ? resto : [1]);
  }, [config.trabalhaDomingo, form.diasSemanaPagamento]);

  const isClienteReadOnly = !!(clienteExistente?.id || buscaDoc.clienteEncontradoId);
  const isDisabled = isRenegociacao || buscaDoc.isVendaAprovadaTravada || form.isRenovacaoTravada || !!(buscaDoc.solicitacaoRenovacaoDetectada);

  // ⚠ A via que CANCELAVA o emprestimo atual SAIU do app em 12/11/2026, no
  //    mesmo dia em que entrou: ela servia para consertar emprestimo lancado
  //    errado, e conserto e operacao de ADMIN, no web. O vendedor nao alcanca
  //    um emprestimo de dias atras -- a liquidacao e a regua do tempo.
  //    `t.tituloSubstituicao` e `t.confirmarSubstituicao` sairam junto.
  const titulo = isRenegociacao
    ? t.tituloRenegociacao
    : buscaDoc.tipoEmprestimoDetectado === 'RENOVACAO'
    ? t.tituloRenovacao
    : buscaDoc.tipoEmprestimoDetectado === 'ADICIONAL'
    ? t.tituloAdicional
    : t.tituloNovaVenda;

  const handleConfirm = () => {
    submit.handleSubmit({
      nome: form.nome,
      documento: form.documento,
      ddiCelular: form.ddiCelular,
      telefoneCelular: form.telefoneCelular,
      ddiFixo: form.ddiFixo,
      telefoneFixo: form.telefoneFixo,
      email: form.email,
      endereco: form.endereco,
      enderecoComercial: form.enderecoComercial,
      segmentoId: form.segmentoId,
      fotoCliente: form.fotoCliente,
      observacoesCliente: form.observacoesCliente,
      valorPrincipal: form.valorPrincipal,
      valorEmprestimo: form.valorEmprestimo,
      numeroParcelas: form.numeroParcelas,
      taxaJuros: form.taxaJuros,
      frequencia: form.frequencia,
      diaSemanaPagamento: form.diaSemanaPagamento,
      diasSemanaPagamento: form.diasSemanaPagamento,
      diaMesPagamento: form.diaMesPagamento,
      diasMesFlexivel: form.diasMesFlexivel,
      iniciarProximoMes: form.iniciarProximoMes,
      dataPrimeiroVencimento: form.dataPrimeiroVencimento,
      observacoesEmprestimo: form.observacoesEmprestimo,
      microValor: form.microValor,
      valorTotal: form.valorTotal,
    });
  };

  const handleClose = () => {
    if (clienteExistente || isRenegociacao || vendaPendenteParam) {
      navigation.goBack();
      return;
    }
    const temDados = form.nome || form.documento || form.telefoneCelular || form.telefoneFixo ||
                     form.email || form.endereco || form.enderecoComercial || form.segmentoId ||
                     form.fotoCliente || form.observacoesCliente;

    if (temDados) {
      if (Platform.OS === 'web') {
        if (window.confirm('Os dados preenchidos serão perdidos. Cancelar?')) navigation.goBack();
      } else {
        Alert.alert(t.cancelarVenda, t.cancelarMsg, [
          { text: t.nao, style: 'cancel' },
          { text: t.simCancelar, style: 'destructive', onPress: () => navigation.goBack() },
        ]);
      }
    } else {
      navigation.goBack();
    }
  };

  const isFormValido = form.isValido(buscaDoc.clienteEncontradoId);

  // -----------------------------------------------------------
  // RENDER
  // -----------------------------------------------------------
  return (
    <View style={styles.container}>
      {/* HEADER */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>{titulo}</Text>
        <TouchableOpacity style={styles.headerCloseBtn} onPress={handleClose} activeOpacity={0.7}>
          <Text style={styles.headerCloseBtnText}>✕</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">

          {/* Banner venda aprovada */}
          {buscaDoc.isVendaAprovadaTravada && (
            <View style={styles.bannerAprovada}>
              <Text style={styles.bannerAprovadaTitulo}>
                ✅ {lang === 'es' ? 'Venta autorizada por el administrador' : 'Venda autorizada pelo administrador'}
              </Text>
              <Text style={styles.bannerAprovadaTexto}>
                {lang === 'es'
                  ? 'Los datos fueron aprobados. Confirme la venta para registrarla.'
                  : 'Os dados foram aprovados. Confirme a venda para registrá-la.'}
              </Text>
            </View>
          )}

          {/* Aviso de rascunho recuperado.
              O app foi morto pelo Android no meio do cadastro e o que estava
              digitado voltou. O aviso não é cortesia: sem ele, o formulário
              preenchido sozinho parece dado do cliente ATUAL, e o vendedor
              grava o cadastro de outra pessoa sem perceber. Por isso tem
              botão de limpar ao lado. */}
          {form.rascunhoRestaurado && (
            <View style={styles.bannerRascunho}>
              <View style={{ flex: 1 }}>
                <Text style={styles.bannerRascunhoTitulo}>
                  {lang === 'es' ? 'Borrador recuperado' : 'Rascunho recuperado'}
                </Text>
                <Text style={styles.bannerRascunhoTexto}>
                  {lang === 'es'
                    ? 'Recuperamos lo que estaba escrito antes de cerrarse la app. Revise si es del cliente correcto.'
                    : 'Recuperamos o que estava preenchido antes de o app fechar. Confira se é do cliente certo.'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.bannerRascunhoBtn}
                onPress={form.limparFormulario}
                activeOpacity={0.7}
              >
                <Text style={styles.bannerRascunhoBtnTexto}>
                  {lang === 'es' ? 'Limpiar' : 'Limpar'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* ===== SEÇÃO CLIENTE ===== */}
          <View style={styles.section}>
            <TouchableOpacity
              style={styles.sectionHeader}
              onPress={() => form.setClienteExpanded(!form.clienteExpanded)}
              activeOpacity={0.7}
            >
              <View style={styles.sectionTitleRow}>
                <Text style={styles.sectionIcon}>👤</Text>
                <Text style={styles.sectionTitle}>{t.secCliente}</Text>
              </View>
              <Text style={styles.sectionChevron}>{form.clienteExpanded ? '▲' : '▼'}</Text>
            </TouchableOpacity>

            {form.clienteExpanded && (
              <View style={styles.sectionBody}>
                <FormularioCliente
                  nome={form.nome} setNome={form.setNome}
                  documento={form.documento} setDocumento={form.setDocumento}
                  telefoneCelular={form.telefoneCelular} setTelefoneCelular={form.setTelefoneCelular}
                  telefoneFixo={form.telefoneFixo} setTelefoneFixo={form.setTelefoneFixo}
                  email={form.email} setEmail={form.setEmail}
                  endereco={form.endereco} setEndereco={form.setEndereco}
                  enderecoComercial={form.enderecoComercial} setEnderecoComercial={form.setEnderecoComercial}
                  segmentoNome={form.segmentoNome}
                  fotoCliente={form.fotoCliente} subindoFoto={form.subindoFoto}
                  observacoesCliente={form.observacoesCliente} setObservacoesCliente={form.setObservacoesCliente}
                  isReadOnly={isClienteReadOnly}
                  isDisabled={isDisabled}
                  camposComErro={form.camposComErro}
                  erroDocumento={form.erroDocumento}
                  limparErroCampo={form.limparErroCampo}
                  getDdiLabel={form.getDdiLabel}
                  openDdiModal={form.openDdiModal}
                  onOpenSegmentoModal={() => form.setShowSegmentoModal(true)}
                  handlePhotoOptions={form.handlePhotoOptions}
                  setFotoCliente={form.setFotoCliente}
                  t={t}
                />
              </View>
            )}
          </View>

          {/* ===== SEÇÃO EMPRÉSTIMO ===== */}
          <View style={styles.section}>
            <TouchableOpacity
              style={styles.sectionHeader}
              onPress={() => form.setEmprestimoExpanded(!form.emprestimoExpanded)}
              activeOpacity={0.7}
            >
              <View style={styles.sectionTitleRow}>
                <Text style={styles.sectionIcon}>💰</Text>
                <Text style={styles.sectionTitle}>{t.secEmprestimo}</Text>
              </View>
              <Text style={styles.sectionChevron}>{form.emprestimoExpanded ? '▲' : '▼'}</Text>
            </TouchableOpacity>

            {form.emprestimoExpanded && (
              <View style={styles.sectionBody}>
                {/* Renovação NÃO trava os campos do empréstimo: o teto é imposto
                    pela fn_renovar_emprestimo, que só aceita a aprovação até o
                    valor autorizado. Acima disso ela devolve [AUTORIZAÇÃO]. */}
                <FormularioEmprestimo
                  valorEmprestimo={form.valorEmprestimo} setValorEmprestimo={form.setValorEmprestimo}
                  numeroParcelas={form.numeroParcelas} setNumeroParcelas={form.setNumeroParcelas}
                  taxaJuros={form.taxaJuros} setTaxaJuros={form.setTaxaJuros}
                  taxaJurosPersonalizada={form.taxaJurosPersonalizada} setTaxaJurosPersonalizada={form.setTaxaJurosPersonalizada}
                  frequencia={form.frequencia} setFrequencia={form.setFrequencia}
                  diasSemanaPagamento={form.diasSemanaPagamento}
                  alternarDiaSemana={form.alternarDiaSemana}
                  definirDiaSemanaUnico={form.setDiaSemanaPagamento}
                  diasSemanaDisponiveis={diasSemanaDisponiveis}
                  diaMesPagamento={form.diaMesPagamento} setDiaMesPagamento={form.setDiaMesPagamento}
                  diasMesFlexivel={form.diasMesFlexivel}
                  dataPrimeiroVencimento={form.dataPrimeiroVencimento} setDataPrimeiroVencimento={form.setDataPrimeiroVencimento}
                  observacoesEmprestimo={form.observacoesEmprestimo} setObservacoesEmprestimo={form.setObservacoesEmprestimo}
                  valorPrincipal={form.valorPrincipal} taxaNum={form.taxaNum} parcelasNum={form.parcelasNum}
                  valorTotal={form.valorTotal} valorParcela={form.valorParcela} totalJuros={form.totalJuros}
                  taxasPermitidas={config.taxasPermitidas} taxasLivre={config.taxasLivre}
                  somenteDiario={config.somenteDiario}
                  isRenegociacao={isRenegociacao} isVendaAprovadaTravada={termosAutorizados}
                  tetoValor={tetoRenovacao}
                  camposComErro={form.camposComErro} lang={lang}
                  handleValorEmprestimoChange={form.handleValorEmprestimoChange}
                  limparErroCampo={form.limparErroCampo}
                  onOpenDatePicker={() => form.setShowDatePicker(true)}
                  onOpenCarrosselFlexivel={() => setCarrosselFlexivelVisible(true)}
                  dataOperacional={dataOperacional}
                  t={t}
                />
              </View>
            )}
          </View>

          {/* ===== SEÇÃO MICROSEGURO ===== */}
          <View style={styles.section}>
            <TouchableOpacity
              style={styles.sectionHeader}
              onPress={() => form.setMicroseguroExpanded(!form.microseguroExpanded)}
              activeOpacity={0.7}
            >
              <View style={styles.sectionTitleRow}>
                <Text style={styles.sectionIcon}>🔵</Text>
                <Text style={styles.sectionTitle}>{t.secMicroseguro}</Text>
                <Text style={styles.sectionSubtitle}>{t.opcional}</Text>
              </View>
              <Text style={styles.sectionChevron}>{form.microseguroExpanded ? '▲' : '▼'}</Text>
            </TouchableOpacity>

            {form.microseguroExpanded && (
              <View style={styles.sectionBody}>
                <SecaoMicroseguro
                  valorMicroseguro={form.valorMicroseguro}
                  handleValorMicroseguroChange={form.handleValorMicroseguroChange}
                  t={t}
                />
              </View>
            )}
          </View>

          {/* ===== RESUMO ===== */}
          <View style={[styles.section, styles.resumoSection]}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitleRow}>
                <Text style={styles.sectionIcon}>📋</Text>
                <Text style={styles.sectionTitle}>{t.secResumo}</Text>
              </View>
            </View>
            <View style={styles.sectionBody}>
              <ResumoVenda
                nome={form.nome} segmentoNome={form.segmentoNome}
                valorPrincipal={form.valorPrincipal} totalJuros={form.totalJuros}
                valorTotal={form.valorTotal} taxaJuros={form.taxaJuros}
                parcelasNum={form.parcelasNum} valorParcela={form.valorParcela}
                frequencia={form.frequencia} dataPrimeiroVencimento={form.dataPrimeiroVencimento}
                microValor={form.microValor}
                isRenegociacao={isRenegociacao} renegociacao={renegociacao}
                t={t}
              />
            </View>
          </View>

          {/* Botão alterar (venda aprovada) */}
          {buscaDoc.isVendaAprovadaTravada && (
            <TouchableOpacity
              style={styles.btnAlterarSolicitado}
              onPress={() => submit.setModalAlterarVisible(true)}
              activeOpacity={0.7}
            >
              <Text style={styles.btnAlterarSolicitadoText}>
                {lang === 'es' ? '✎ Alterar préstamo solicitado' : '✎ Alterar empréstimo solicitado'}
              </Text>
            </TouchableOpacity>
          )}

          <View style={{ height: 100 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* FOOTER - BOTÃO CONFIRMAR */}
      <View style={styles.footer}>
        <AvisoDiaAntigo variante="linha" />
        <TouchableOpacity
          style={[
            styles.confirmButton,
            isFormValido ? styles.confirmButtonEnabled : styles.confirmButtonDisabled,
            submit.submitting && styles.confirmButtonDisabled,
          ]}
          onPress={handleConfirm}
          activeOpacity={0.8}
          disabled={submit.submitting || !isFormValido}
        >
          {submit.submitting ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ActivityIndicator color="#fff" size="small" />
              <Text style={styles.confirmButtonText}>{t.processando}</Text>
            </View>
          ) : (
            <Text style={[styles.confirmButtonText, !isFormValido && styles.confirmButtonTextDisabled]}>
              ✓ {isRenegociacao ? t.confirmarRenegociacao : t.confirmarVenda}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {/* ===== MODAIS ===== */}
      <ModalBuscaDocumento
        visible={buscaDoc.modalDocVisible}
        lang={lang}
        docBusca={buscaDoc.docBusca}
        setDocBusca={buscaDoc.setDocBusca}
        buscandoDoc={buscaDoc.buscandoDoc}
        onBuscar={buscaDoc.buscarClientePorDocumento}
        onCancel={() => { buscaDoc.setModalDocVisible(false); navigation.goBack(); }}
      />

      <ModalResultado
        visible={submit.showResultado}
        resultado={submit.resultado}
        t={t}
        onClose={submit.handleFecharResultado}
      />

      <ModalDDI
        visible={form.showDdiModal}
        ddiAtivo={form.ddiTarget === 'celular' ? form.ddiCelular : form.ddiFixo}
        t={t}
        onSelect={form.handleSelectDdi}
        onClose={() => form.setShowDdiModal(false)}
      />

      <ModalSegmento
        visible={form.showSegmentoModal}
        segmentos={config.segmentos}
        segmentosLoading={config.segmentosLoading}
        segmentoId={form.segmentoId}
        segmentoBusca={form.segmentoBusca}
        segmentoBuscaRef={form.segmentoBuscaRef}
        t={t}
        onSelect={form.handleSelectSegmento}
        onClear={() => { form.setSegmentoId(null); form.setSegmentoNome(''); }}
        onSetBusca={form.setSegmentoBusca}
        onClose={() => form.setShowSegmentoModal(false)}
      />

      <ModalCalendario
        visible={form.showDatePicker}
        dataSelecionada={form.dataPrimeiroVencimento}
        trabalhaDomingo={config.trabalhaDomingo}
        feriadosSet={config.feriadosSet}
        lang={lang}
        t={t}
        minDate={dataOperacional}
        onSelect={form.setDataPrimeiroVencimento}
        onClose={() => form.setShowDatePicker(false)}
      />

      {/* Flexível: a data da 1ª parcela e os dias do mês saem daqui juntos, e
          o Finalizar valida o cronograma no banco antes de fechar. Ver
          sql/2026-09-26_datas_parcelas_unificadas.sql.
          A folha é aberta pelo próprio toque em "Flexível", no
          FormularioEmprestimo — não há botão intermediário.
          `dataInicial` só é reaproveitada quando o flexível JÁ foi
          configurado: sem isso, quem viesse de DIÁRIO ou MENSAL abriria a
          folha com a âncora escolhida por outra frequência, e o bloco
          "Primeira parcela" apareceria preenchido sem ter tocado em nada. */}
      <CarrosselFlexivel
        visible={carrosselFlexivelVisible}
        onClose={() => setCarrosselFlexivelVisible(false)}
        lang={lang}
        numeroParcelas={parseInt(form.numeroParcelas, 10) || 1}
        dataOperacional={dataOperacional}
        dataInicial={form.diasMesFlexivel.length > 0 ? form.dataPrimeiroVencimento : null}
        diasIniciais={form.diasMesFlexivel}
        onConfirmar={(data, dias) => {
          form.setDataPrimeiroVencimento(data);
          form.setDiasMesFlexivel(dias);
        }}
      />

      <ModalAlteracao
        visible={submit.modalAlterarVisible}
        lang={lang}
        textoAlteracao={submit.textoAlteracao}
        setTextoAlteracao={submit.setTextoAlteracao}
        enviandoAlteracao={submit.enviandoAlteracao}
        onEnviar={submit.enviarPedidoAlteracao}
        onClose={() => submit.setModalAlterarVisible(false)}
      />
    </View>
  );
}