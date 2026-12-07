import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import { supabase } from '../services/supabase';
import { definirIdiomaDasMensagens } from '../utils/mensagemErro';
import { esquecerAuditoria, registrarAcao } from '../services/auditoriaApp';

interface VendedorAuth {
  id: string;
  codigo: string;
  nome: string;
  email: string | null;
  empresa_id: string | null;
  user_id: string | null;
  foto_url: string | null;
  rota_id: string;
  rota_nome: string;
}

interface AuthContextType {
  vendedor: VendedorAuth | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  idioma: 'pt-BR' | 'es';
  setIdioma: (idioma: 'pt-BR' | 'es') => void;
  signIn: (codigo: string) => Promise<{ success: boolean; error?: string }>;
  signOut: () => Promise<void>;
  /**
   * Refaz a sessão do Supabase com o código guardado. Devolve `false`
   * quando não dá — e nesse caso já derrubou o vendedor para o login.
   *
   * Quem pega um erro de permissão chama isto e manda o vendedor repetir,
   * em vez de deixá-lo numa tela que lê e não grava.
   */
  recuperarSessao: () => Promise<boolean>;
  /**
   * Troca a foto do vendedor na sessão (cabeçalho e Perfil) sem refazer o
   * login. Quem grava no banco é `fn_vendedor_definir_foto`; isto só
   * acompanha. A foto é UMA, e o web também a altera — por isso o Perfil
   * chama isto também ao ler o cadastro, para a sessão não ficar velha.
   */
  atualizarFoto: (url: string | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Textos em PT-BR e ES
const errorTexts = {
  'pt-BR': {
    invalidCode: 'Código de vendedor inválido',
    inactive: 'Vendedor inativo. Entre em contato com o suporte.',
    noRoute: 'Você não possui uma rota vinculada. Entre em contato com o administrador.',
  },
  'es': {
    invalidCode: 'Código de vendedor inválido',
    inactive: 'Vendedor inactivo. Contacte al soporte.',
    noRoute: 'No tiene una ruta vinculada. Contacte al administrador.',
  }
};

/**
 * Conta ao painel de controle do web que o app abriu, e em que versão.
 *
 * Antes de 04/11/2026 a versão só existia no aparelho, e não havia como
 * saber quem ainda rodava build antiga. Quem é o vendedor sai de
 * `auth.uid()` no banco, por isso só chama com sessão garantida — como
 * `anon` a função é negada.
 *
 * NUNCA atrapalha a abertura: não espera, e toda falha é engolida.
 */
const registrarAcessoApp = () => {
  void (async () => {
    try {
      await supabase.rpc('fn_registrar_acesso_app', {
        p_versao: Constants.expoConfig?.version ?? null,
        p_plataforma: Platform.OS,
      });
    } catch {
      // sem rede ou função ausente: o painel só fica sem a informação
    }
  })();
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [vendedor, setVendedor] = useState<VendedorAuth | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [idioma, setIdiomaState] = useState<'pt-BR' | 'es'>('pt-BR');

  // Carregar vendedor e idioma salvos ao iniciar
  useEffect(() => {
    loadStoredData();
  }, []);

  /**
   * O relógio de renovação do token e a volta do segundo plano.
   *
   * `autoRefreshToken: true` no cliente NÃO BASTA em React Native: o
   * temporizador não roda com o app em segundo plano, e o supabase-js pede
   * explicitamente que se chame `startAutoRefresh` e `stopAutoRefresh` a cada
   * mudança de estado. Sem isso, o vendedor que sai para responder um
   * WhatsApp e volta meia hora depois pode achar a sessão vencida.
   *
   * E ao voltar, confere: se a sessão caiu de vez, refaz. É o mesmo caminho
   * da abertura do app, no momento em que ele volta a precisar dela.
   */
  useEffect(() => {
    const assinatura = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') {
        supabase.auth.startAutoRefresh();
        if (vendedor) void garantirSessao(vendedor);
      } else {
        supabase.auth.stopAutoRefresh();
      }
    });
    if (AppState.currentState === 'active') supabase.auth.startAutoRefresh();
    return () => assinatura.remove();
  }, [vendedor]);

  /**
   * Garante que o pedido sai como `authenticated`, e não como `anon`.
   *
   * O QUE ACONTECIA ANTES, e foi visto no campo em 09/10/2026 às 21h49: o
   * app restaurava o vendedor do AsyncStorage, via que a sessão do Supabase
   * tinha caído, escrevia um aviso no console e SEGUIA como se estivesse
   * logado. A tela carregava normalmente, porque as funções de leitura
   * (`fn_liquidacao_dia_completa`, `fn_data_hoje_rota`, `fn_listar_notas`)
   * têm `anon` no ACL. Aí o vendedor tentava abrir o dia e levava
   *
   *     permission denied for function fn_abrir_liquidacao_diaria
   *
   * porque as funções de ESCRITA só aceitam `authenticated`. O mesmo valia
   * para registrar pagamento.
   *
   * POR QUE DÁ PARA RELOGAR SOZINHO: a senha do vendedor É o código de
   * acesso dele, e o código já está no `vendedor_data` desde o primeiro
   * login. Reautenticar não expõe nada que não estivesse guardado — e poupa
   * o vendedor de descobrir o problema no meio da rua, com o cliente na
   * frente.
   *
   * SE FALHAR, derruba. Código trocado ou vendedor desativado têm de levar ao
   * login; seguir com a tela carregada e as escritas negadas é o pior dos
   * mundos, que foi exatamente o que aconteceu.
   *
   * ⚠ MAS FALTA DE REDE NÃO É CREDENCIAL INVÁLIDA, e tratar as duas igual
   * é pior que o problema original. Derrubar sem rede põe o cobrador numa
   * tela de login que ele NÃO CONSEGUE PASSAR — entrar exige rede tanto
   * quanto refazer a sessão. Ele fica preso do lado de fora, na rua, com o
   * cliente na frente. Desde 27/10/2026, erro de transporte mantém o
   * vendedor e tenta de novo na próxima volta do segundo plano; só recusa
   * do servidor (4xx) derruba.
   */
  const garantirSessao = async (v: VendedorAuth): Promise<boolean> => {
    const { data } = await supabase.auth.getSession();
    if (data?.session) return true;

    const { error } = await supabase.auth.signInWithPassword({
      email: `${v.codigo}@apprutea.internal`,
      password: v.codigo,
    });

    if (error) {
      // O que distingue as duas: uma recusa de credencial tem status 4xx do
      // servidor. Sem rede, o `fetch` nem chega lá — vem sem status, ou com
      // 5xx, ou com AuthRetryableFetchError. Na dúvida, MANTÉM: o pior caso
      // de manter é uma tela que não grava e avisa; o pior caso de derrubar
      // é um cobrador trancado fora do app.
      const status = (error as any)?.status;
      const recusaDoServidor = typeof status === 'number' && status >= 400 && status < 500;

      if (!recusaDoServidor) {
        console.warn('Sessão não refeita agora (parece rede):', error.message);
        registrarAcao('SESSAO_RECUPERADA', {
          vendedorId: v.id,
          detalhe: 'adiada, falha de transporte: ' + error.message,
        });
        return false;
      }

      console.warn('Não foi possível refazer a sessão:', error.message);
      registrarAcao('SESSAO_RECUPERADA', {
        vendedorId: v.id,
        detalhe: 'nao deu: ' + error.message,
      });
      await AsyncStorage.removeItem('vendedor_data');
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem('vendedor_data');
      }
      setVendedor(null);
      return false;
    }

    // Chegou aqui: a sessao TINHA caido e foi refeita em silencio. E o evento
    // por tras do "permission denied" que o vendedor viu em 09/10 — e o unico
    // desta lista que nao da para derivar de tabela nenhuma, porque nada e
    // gravado quando acontece.
    registrarAcao('SESSAO_RECUPERADA', {
      vendedorId: v.id,
      detalhe: 'sessao refeita com o codigo guardado',
    });
    return true;
  };

  const loadStoredData = async () => {
    try {
      const [storedVendedor, storedIdioma] = await Promise.all([
        AsyncStorage.getItem('vendedor_data'),
        AsyncStorage.getItem('app_idioma'),
      ]);

      // Fallback para localStorage no web
      const vendedorRaw = storedVendedor
        || (typeof window !== 'undefined' ? window.localStorage?.getItem('vendedor_data') : null);
      const idiomaRaw = storedIdioma
        || (typeof window !== 'undefined' ? window.localStorage?.getItem('app_idioma') : null);

      if (vendedorRaw) {
        const v: VendedorAuth = JSON.parse(vendedorRaw);
        setVendedor(v);
        if (await garantirSessao(v)) registrarAcessoApp();
      }

      if (idiomaRaw === 'pt-BR' || idiomaRaw === 'es') {
        setIdiomaState(idiomaRaw);
        definirIdiomaDasMensagens(idiomaRaw);
      }
    } catch (error) {
      console.error('Erro ao carregar dados:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const setIdioma = async (novoIdioma: 'pt-BR' | 'es') => {
    try {
      await AsyncStorage.setItem('app_idioma', novoIdioma);
      setIdiomaState(novoIdioma);
      definirIdiomaDasMensagens(novoIdioma);
    } catch (error) {
      console.error('Erro ao salvar idioma:', error);
    }
  };

  const signIn = async (codigo: string): Promise<{ success: boolean; error?: string }> => {
    const t = errorTexts[idioma];
    
    try {
      // 1. Fazer login no Supabase primeiro (email = codigo@apprutea.internal)
      const authEmail = `${codigo}@apprutea.internal`;
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: codigo,
      });

      if (authError || !authData?.user) {
        return { success: false, error: t.invalidCode };
      }

      // 2. Agora autenticado — buscar dados do vendedor PELO LOGIN, não pelo
      // código, e sem a coluna do código (25/11/2026). O código é a senha:
      // o banco vai fechar `vendedores.codigo_acesso` para quem está logado,
      // e um `select('*')` ou um filtro por ela derrubaria este login.
      const { data: vendedorData, error: vendedorError } = await supabase
        .from('vendedores')
        .select('id, nome, email, empresa_id, user_id, foto_url, status')
        .eq('user_id', authData.user.id)
        .single();

      if (vendedorError || !vendedorData) {
        await supabase.auth.signOut();
        return { success: false, error: t.invalidCode };
      }

      if (vendedorData.status && vendedorData.status.toLowerCase() === 'inativo') {
        await supabase.auth.signOut();
        return { success: false, error: t.inactive };
      }

      // 3. Buscar rota do vendedor
      const { data: rotaData, error: rotaError } = await supabase
        .from('rotas')
        .select('id, nome')
        .eq('vendedor_id', vendedorData.id)
        .single();

      if (rotaError || !rotaData) {
        await supabase.auth.signOut();
        return { success: false, error: t.noRoute };
      }

      // 4. Montar objeto do vendedor autenticado
      const vendedorAuth: VendedorAuth = {
        id: vendedorData.id,
        codigo: codigo,
        nome: vendedorData.nome,
        email: vendedorData.email,
        empresa_id: vendedorData.empresa_id,
        user_id: vendedorData.user_id,
        foto_url: vendedorData.foto_url,
        rota_id: rotaData.id,
        rota_nome: rotaData.nome,
      };

      // 5. Salvar no AsyncStorage e localStorage
      await AsyncStorage.setItem('vendedor_data', JSON.stringify(vendedorAuth));
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem('vendedor_data', JSON.stringify(vendedorAuth));
      }
      setVendedor(vendedorAuth);
      registrarAcessoApp();

      return { success: true };
    } catch (error: any) {
      console.error('Erro no login:', error);
      return { success: false, error: error.message || t.invalidCode };
    }
  };

  const atualizarFoto = (url: string | null) => {
    setVendedor(prev => {
      if (!prev || prev.foto_url === url) return prev;
      const novo = { ...prev, foto_url: url };
      AsyncStorage.setItem('vendedor_data', JSON.stringify(novo)).catch(() => {});
      if (typeof window !== 'undefined' && window.localStorage) {
        try { window.localStorage.setItem('vendedor_data', JSON.stringify(novo)); } catch {}
      }
      return novo;
    });
  };

  const signOut = async () => {
    try {
      await AsyncStorage.removeItem('vendedor_data');
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem('vendedor_data');
      }
      await supabase.auth.signOut();
      setVendedor(null);
      // A chave do proximo vendedor pode ser outra.
      esquecerAuditoria();
    } catch (error) {
      console.error('Erro no logout:', error);
    }
  };

  return (
    <AuthContext.Provider value={{
      vendedor,
      isLoading,
      isAuthenticated: !!vendedor,
      idioma,
      setIdioma,
      signIn,
      signOut,
      recuperarSessao: async () => (vendedor ? garantirSessao(vendedor) : false),
      atualizarFoto,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
}