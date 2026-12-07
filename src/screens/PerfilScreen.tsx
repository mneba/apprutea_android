import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from '../components/texto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '../contexts/AuthContext';
import { mensagemErro } from '../utils/mensagemErro';
import { supabase } from '../services/supabase';
import { data as dataBr } from '../utils/formato';

type Language = 'pt-BR' | 'es';

interface VendedorCompleto {
  id: string;
  nome: string;
  apellidos: string | null;
  codigo_acesso: string;
  foto_url: string | null;
  email: string | null;
  telefone: string | null;
  documento: string | null;
  endereco: string | null;
  data_admissao: string | null;
  status: string;
  codigo_vendedor: string | null;
}

const textos = {
  'pt-BR': {
    titulo: 'Meu Perfil',
    codigo: 'Código',
    infoContato: 'Informações de Contato',
    email: 'Email',
    telefone: 'Telefone',
    dataAdmissao: 'Data Admissão',
    outrasInfos: 'Outras Informações',
    documento: 'Documento',
    endereco: 'Endereço',
    sairConta: 'Sair da Conta',
    confirmarSair: 'Deseja realmente sair do aplicativo?',
    cancelar: 'Cancelar',
    sair: 'Sair',
    semInfo: 'Não informado',
    carregando: 'Carregando perfil...',
    erroCarregar: 'Erro ao carregar dados do perfil',
    fotoTitulo: 'Sua foto',
    fotoPergunta: 'O que deseja fazer?',
    fotoCamera: 'Tirar foto',
    fotoGaleria: 'Escolher da galeria',
    fotoRemover: 'Remover foto',
    fotoTrocar: 'Trocar foto',
    permCamera: 'Permissão de câmera necessária',
    permGaleria: 'Permissão de galeria necessária',
    erro: 'Erro',
    erroFoto: 'Não foi possível salvar a foto.',
  },
  'es': {
    titulo: 'Mi Perfil',
    codigo: 'Código',
    infoContato: 'Información de Contacto',
    email: 'Email',
    telefone: 'Teléfono',
    dataAdmissao: 'Fecha Admisión',
    outrasInfos: 'Otras Informaciones',
    documento: 'Documento',
    endereco: 'Dirección',
    sairConta: 'Cerrar Sesión',
    confirmarSair: '¿Desea salir de la aplicación?',
    cancelar: 'Cancelar',
    sair: 'Salir',
    semInfo: 'No informado',
    carregando: 'Cargando perfil...',
    erroCarregar: 'Error al cargar datos del perfil',
    fotoTitulo: 'Su foto',
    fotoPergunta: '¿Qué desea hacer?',
    fotoCamera: 'Tomar foto',
    fotoGaleria: 'Elegir de la galería',
    fotoRemover: 'Quitar foto',
    fotoTrocar: 'Cambiar foto',
    permCamera: 'Permiso de cámara necesario',
    permGaleria: 'Permiso de galería necesario',
    erro: 'Error',
    erroFoto: 'No fue posible guardar la foto.',
  },
};

export default function PerfilScreen({ navigation }: any) {
  const { vendedor, signOut, idioma, setIdioma, atualizarFoto } = useAuth();
  const insets = useSafeAreaInsets();
  const [vendedorCompleto, setVendedorCompleto] = useState<VendedorCompleto | null>(null);
  const [loading, setLoading] = useState(true);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const language: Language = (idioma as Language) || 'pt-BR';
  const t = textos[language];

  useEffect(() => {
    carregarPerfil();
  }, []);

  const carregarPerfil = async () => {
    if (!vendedor) return;

    try {
      const { data, error } = await supabase
        .from('vendedores')
        // Sem `codigo_acesso`: o banco vai fechar essa coluna (é a senha). O
        // código que aparece aqui é o que o próprio vendedor digitou no login.
        .select('id, nome, apellidos, foto_url, email, telefone, documento, endereco, data_admissao, status, codigo_vendedor')
        .eq('id', vendedor.id)
        .single();

      if (error) throw error;
      setVendedorCompleto({ ...data, codigo_acesso: vendedor.codigo });
      // A foto também muda pelo web: a sessão guardada no aparelho acompanha.
      atualizarFoto(data.foto_url ?? null);
    } catch (error) {
      console.error('Erro ao carregar perfil:', error);
      // Fallback: usa dados do AuthContext
      setVendedorCompleto({
        id: vendedor.id,
        nome: vendedor.nome,
        apellidos: null,
        codigo_acesso: vendedor.codigo,
        foto_url: vendedor.foto_url,
        email: vendedor.email,
        telefone: null,
        documento: null,
        endereco: null,
        data_admissao: null,
        status: 'ATIVO',
        codigo_vendedor: null,
      });
    } finally {
      setLoading(false);
    }
  };

  // ── Foto do vendedor ──
  // UMA foto só (`vendedores.foto_url`), alterável pelo vendedor aqui e pela
  // administração no web. A foto de identificação da empresa fica em Anexos,
  // no web, e o vendedor não a vê. Quem grava é `fn_vendedor_definir_foto`,
  // que só mexe no cadastro de quem está logado.
  const gravarFoto = async (url: string | null) => {
    const { error } = await supabase.rpc('fn_vendedor_definir_foto', { p_url: url });
    if (error) throw error;
    setVendedorCompleto(prev => (prev ? { ...prev, foto_url: url } : prev));
    atualizarFoto(url);
  };

  const enviarFoto = async (modo: 'camera' | 'gallery') => {
    if (!vendedor) return;
    try {
      const perm = modo === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('', modo === 'camera' ? t.permCamera : t.permGaleria);
        return;
      }
      const opcoes: ImagePicker.ImagePickerOptions = {
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.6,
        base64: true,
      };
      const res = modo === 'camera'
        ? await ImagePicker.launchCameraAsync(opcoes)
        : await ImagePicker.launchImageLibraryAsync(opcoes);
      if (res.canceled || !res.assets?.[0]?.base64) return;

      setEnviandoFoto(true);
      const asset = res.assets[0];
      const png = (asset.uri.split('.').pop() || '').toLowerCase().startsWith('png');
      const caminho = `vendedores/${vendedor.id}.${png ? 'png' : 'jpg'}`;
      const bin = atob(asset.base64!);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);

      const { error: upErr } = await supabase.storage
        .from('fotos')
        .upload(caminho, bytes, { contentType: png ? 'image/png' : 'image/jpeg', upsert: true });
      if (upErr) throw upErr;

      const { data: pub } = supabase.storage.from('fotos').getPublicUrl(caminho);
      // O `?t=` fura o cache: o caminho é sempre o mesmo para o vendedor.
      await gravarFoto(`${pub.publicUrl}?t=${Date.now()}`);
    } catch (e: any) {
      console.error('❌ Erro ao salvar foto do vendedor:', e);
      Alert.alert(t.erro, mensagemErro(e, t.erroFoto));
    } finally {
      setEnviandoFoto(false);
    }
  };

  const removerFoto = async () => {
    try {
      setEnviandoFoto(true);
      await gravarFoto(null);
    } catch (e: any) {
      Alert.alert(t.erro, mensagemErro(e, t.erroFoto));
    } finally {
      setEnviandoFoto(false);
    }
  };

  const escolherFoto = () => {
    if (enviandoFoto) return;
    if (Platform.OS === 'web') { enviarFoto('gallery'); return; }
    const botoes: any[] = [
      { text: t.fotoCamera, onPress: () => enviarFoto('camera') },
      { text: t.fotoGaleria, onPress: () => enviarFoto('gallery') },
    ];
    if (vendedorCompleto?.foto_url) {
      botoes.push({ text: t.fotoRemover, style: 'destructive', onPress: removerFoto });
    }
    botoes.push({ text: t.cancelar, style: 'cancel' });
    Alert.alert(t.fotoTitulo, t.fotoPergunta, botoes);
  };

  const handleLogout = () => {
    if (Platform.OS === 'web') {
      if (window.confirm(t.confirmarSair)) signOut();
    } else {
      Alert.alert(
        t.sairConta,
        t.confirmarSair,
        [
          { text: t.cancelar, style: 'cancel' },
          { text: t.sair, onPress: signOut, style: 'destructive' },
        ]
      );
    }
  };

  const formatarData = (data: string | null) => {
    if (!data) return t.semInfo;
    try {
      const d = new Date(data);
      return dataBr(d);
    } catch {
      return data;
    }
  };

  const formatarTelefone = (tel: string | null) => {
    if (!tel) return t.semInfo;
    // Se já tem formatação, retorna como está
    if (tel.includes('(') || tel.includes('+')) return tel;
    // Tenta formatar brasileiro
    const limpo = tel.replace(/\D/g, '');
    if (limpo.length === 11) {
      return `(${limpo.slice(0, 2)}) ${limpo.slice(2, 7)}-${limpo.slice(7)}`;
    }
    if (limpo.length === 13 && limpo.startsWith('55')) {
      return `+${limpo.slice(0, 2)} (${limpo.slice(2, 4)}) ${limpo.slice(4, 9)}-${limpo.slice(9)}`;
    }
    return tel;
  };

  const handleLigar = (telefone: string | null) => {
    if (!telefone) return;
    Linking.openURL(`tel:${telefone}`);
  };

  const handleEmail = (email: string | null) => {
    if (!email) return;
    Linking.openURL(`mailto:${email}`);
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#3B82F6" />
        <Text style={styles.loadingText}>{t.carregando}</Text>
      </View>
    );
  }

  const v = vendedorCompleto;
  const nomeCompleto = v ? `${v.nome}${v.apellidos ? ' ' + v.apellidos : ''}` : '';
  const temContato = v?.email || v?.telefone || v?.data_admissao;
  const temOutrasInfos = v?.documento || v?.endereco;

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t.titulo}</Text>
        <TouchableOpacity
          onPress={() => setIdioma(language === 'pt-BR' ? 'es' : 'pt-BR')}
          style={styles.langButton}
        >
          <Ionicons name="globe-outline" size={16} color="#fff" />
          <Text style={styles.langLabel}>{language === 'pt-BR' ? 'PT' : 'ES'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Card Avatar + Nome */}
        <View style={styles.avatarCard}>
          <TouchableOpacity
            onPress={escolherFoto}
            activeOpacity={0.8}
            style={styles.avatarToque}
            accessibilityLabel={t.fotoTrocar}
          >
            <View style={styles.avatarContainer}>
              {v?.foto_url ? (
                <Image source={{ uri: v.foto_url }} style={styles.avatarImage} />
              ) : (
                <View style={styles.avatarPlaceholder}>
                  <Ionicons name="person" size={48} color="#3B82F6" />
                </View>
              )}
              {enviandoFoto && (
                <View style={styles.avatarEnviando}>
                  <ActivityIndicator color="#fff" />
                </View>
              )}
            </View>
            <View style={styles.avatarCamera}>
              <Ionicons name="camera" size={16} color="#fff" />
            </View>
          </TouchableOpacity>
          <Text style={styles.nomeCompleto}>{nomeCompleto}</Text>
          <View style={styles.codigoRow}>
            <Ionicons name="shield-checkmark-outline" size={14} color="#6B7280" />
            <Text style={styles.codigoText}>{t.codigo}: {v?.codigo_acesso || '-'}</Text>
          </View>
        </View>

        {/* Card Informações de Contato */}
        {temContato && (
          <View style={styles.infoCard}>
            <Text style={styles.infoCardTitle}>{t.infoContato}</Text>
            <View style={styles.infoCardDivider} />

            {v?.email && (
              <TouchableOpacity style={styles.infoRow} onPress={() => handleEmail(v.email)}>
                <View style={[styles.infoIconContainer, { backgroundColor: '#DBEAFE' }]}>
                  <Ionicons name="mail-outline" size={20} color="#3B82F6" />
                </View>
                <View style={styles.infoRowContent}>
                  <Text style={styles.infoRowLabel}>{t.email}</Text>
                  <Text style={styles.infoRowValue}>{v.email}</Text>
                </View>
              </TouchableOpacity>
            )}

            {v?.telefone && (
              <TouchableOpacity style={styles.infoRow} onPress={() => handleLigar(v.telefone)}>
                <View style={[styles.infoIconContainer, { backgroundColor: '#D1FAE5' }]}>
                  <Ionicons name="call-outline" size={20} color="#10B981" />
                </View>
                <View style={styles.infoRowContent}>
                  <Text style={styles.infoRowLabel}>{t.telefone}</Text>
                  <Text style={styles.infoRowValue}>{formatarTelefone(v.telefone)}</Text>
                </View>
              </TouchableOpacity>
            )}

            {v?.data_admissao && (
              <View style={styles.infoRow}>
                <View style={[styles.infoIconContainer, { backgroundColor: '#FEF3C7' }]}>
                  <Ionicons name="calendar-outline" size={20} color="#D97706" />
                </View>
                <View style={styles.infoRowContent}>
                  <Text style={styles.infoRowLabel}>{t.dataAdmissao}</Text>
                  <Text style={styles.infoRowValue}>{formatarData(v.data_admissao)}</Text>
                </View>
              </View>
            )}
          </View>
        )}

        {/* Card Outras Informações */}
        {temOutrasInfos && (
          <View style={styles.infoCard}>
            <Text style={styles.infoCardTitle}>{t.outrasInfos}</Text>
            <View style={styles.infoCardDivider} />

            {v?.documento && (
              <View style={styles.infoRowSimple}>
                <Text style={styles.infoRowSimpleLabel}>{t.documento}</Text>
                <Text style={styles.infoRowSimpleValue}>{v.documento}</Text>
              </View>
            )}

            {v?.endereco && (
              <View style={styles.infoRowSimple}>
                <Text style={styles.infoRowSimpleLabel}>{t.endereco}</Text>
                <Text style={styles.infoRowSimpleValue}>{v.endereco}</Text>
              </View>
            )}
          </View>
        )}

        {/* Botão Sair */}
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={20} color="#fff" />
          <Text style={styles.logoutText}>{t.sairConta}</Text>
        </TouchableOpacity>

        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#EEF2FF',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#EEF2FF',
  },
  loadingText: {
    fontSize: 14,
    color: '#6B7280',
    marginTop: 12,
  },

  // Header
  header: {
    backgroundColor: '#3B82F6',
    paddingBottom: 20,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backIcon: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '600',
  },
  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  headerSpacer: {
    width: 40,
  },
  langButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 8,
    gap: 4,
  },
  langText: {
    fontSize: 16,
  },
  langLabel: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },

  // Content
  content: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
  },

  // Avatar Card
  avatarCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 3,
  },
  avatarToque: {
    marginBottom: 16,
  },
  avatarCamera: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#3B82F6',
    borderWidth: 2,
    borderColor: '#fff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarEnviando: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    overflow: 'hidden',
    backgroundColor: '#DBEAFE',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#3B82F6',
  },
  avatarImage: {
    width: 100,
    height: 100,
    borderRadius: 50,
  },
  avatarPlaceholder: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#DBEAFE',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarIcon: {
    fontSize: 48,
  },
  nomeCompleto: {
    fontSize: 22,
    fontWeight: '700',
    color: '#1F2937',
    textAlign: 'center',
    marginBottom: 8,
  },
  codigoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  codigoIcon: {
    fontSize: 14,
  },
  codigoText: {
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '500',
  },

  // Info Card
  infoCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 3,
  },
  infoCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
    marginBottom: 12,
  },
  infoCardDivider: {
    height: 1,
    backgroundColor: '#E5E7EB',
    marginBottom: 16,
  },

  // Info Row (com ícone)
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  infoIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  infoRowIcon: {
    fontSize: 20,
  },
  infoRowContent: {
    flex: 1,
  },
  infoRowLabel: {
    fontSize: 12,
    color: '#9CA3AF',
    fontWeight: '500',
    marginBottom: 2,
  },
  infoRowValue: {
    fontSize: 15,
    color: '#1F2937',
    fontWeight: '600',
  },

  // Info Row Simple (sem ícone)
  infoRowSimple: {
    marginBottom: 14,
  },
  infoRowSimpleLabel: {
    fontSize: 12,
    color: '#9CA3AF',
    fontWeight: '500',
    marginBottom: 4,
  },
  infoRowSimpleValue: {
    fontSize: 15,
    color: '#1F2937',
    fontWeight: '600',
  },

  // Logout
  logoutButton: {
    backgroundColor: '#EF4444',
    borderRadius: 12,
    paddingVertical: 16,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  logoutIcon: {
    fontSize: 18,
  },
  logoutText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});