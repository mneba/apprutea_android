// ============================================================
// useEmpresaPais — de que país é a empresa do vendedor? (06/12 e 19/12/2026)
//
// Para a régua do documento (utils/documento.ts): CPF/CNPJ no Brasil, formato
// na Colômbia, livre no resto. O país sai do FUSO da empresa, a mesma régua do
// banco (fn_empresa_pais).
//
// Lido uma vez por empresa, com cache de módulo. ⚠ Falha de leitura devolve
// `null` (não confere na tela): quem garante é o banco, que recusa a venda
// com a mesma mensagem. Travar a tela por uma leitura que falhou seria pior.
// ============================================================

import { useEffect, useState } from 'react';
import { supabase } from '../services/supabase';
import { useAuth } from '../contexts/AuthContext';
import { paisDoFuso, type PaisDocumento } from '../utils/documento';

const cache = new Map<string, PaisDocumento>();

export function useEmpresaPais(): PaisDocumento {
  const { vendedor } = useAuth();
  const empresaId = vendedor?.empresa_id ?? null;
  const [valor, setValor] = useState<PaisDocumento>(empresaId ? cache.get(empresaId) ?? null : null);

  useEffect(() => {
    if (!empresaId) return;
    if (cache.has(empresaId)) { setValor(cache.get(empresaId)!); return; }
    let vivo = true;
    supabase.from('empresas').select('timezone').eq('id', empresaId).maybeSingle().then(
      ({ data, error }) => {
        if (error) return;
        const v = paisDoFuso((data as any)?.timezone);
        cache.set(empresaId, v);
        if (vivo) setValor(v);
      },
      () => {},
    );
    return () => { vivo = false; };
  }, [empresaId]);

  return valor;
}

/** A empresa é do Brasil? Mantido para quem só precisa disso. */
export function useEmpresaNoBrasil(): boolean {
  return useEmpresaPais() === 'BR';
}
