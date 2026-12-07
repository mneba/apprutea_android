// ============================================================
// useEmpresaNoBrasil — a empresa do vendedor é do Brasil? (06/12/2026)
//
// Para a régua de CPF/CNPJ (utils/documento.ts): só no Brasil, e o Brasil sai
// do FUSO da empresa, a mesma régua do banco (fn_empresa_no_brasil).
//
// Lido uma vez por empresa, com cache de módulo. ⚠ Falha de leitura devolve
// `false` (não confere na tela): quem garante é o banco, que recusa a venda
// com a mesma mensagem. Travar a tela por uma leitura que falhou seria pior.
// ============================================================

import { useEffect, useState } from 'react';
import { supabase } from '../services/supabase';
import { useAuth } from '../contexts/AuthContext';
import { fusoNoBrasil } from '../utils/documento';

const cache = new Map<string, boolean>();

export function useEmpresaNoBrasil(): boolean {
  const { vendedor } = useAuth();
  const empresaId = vendedor?.empresa_id ?? null;
  const [valor, setValor] = useState<boolean>(empresaId ? cache.get(empresaId) ?? false : false);

  useEffect(() => {
    if (!empresaId) return;
    if (cache.has(empresaId)) { setValor(cache.get(empresaId)!); return; }
    let vivo = true;
    supabase.from('empresas').select('timezone').eq('id', empresaId).maybeSingle().then(
      ({ data, error }) => {
        if (error) return;
        const v = fusoNoBrasil((data as any)?.timezone);
        cache.set(empresaId, v);
        if (vivo) setValor(v);
      },
      () => {},
    );
    return () => { vivo = false; };
  }, [empresaId]);

  return valor;
}
