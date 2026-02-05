// src/config/instruments.ts
import { createClient } from '@supabase/supabase-js';

export type InstrumentConfig = {
  id: string;             // uuid en Supabase
  symbol: string;         // EURUSD, XAUUSD, etc. (interno)
  providerSymbol: string; // símbolo en proveedor (EUR/USD, XAU/USD, etc.)
  dataSource: string;     // 'twelvedata', 'otro', etc.

  digits: number;         // decimales del precio (5 en EURUSD, 3 en USDJPY, etc.)
  spreadMinPips?: number | null; // spread mínimo en PIPS
  spreadMaxPips?: number | null; // spread máximo en PIPS (opcional)
};

type DbInstrumentRow = {
  id: string;
  symbol: string;
  feed_symbol: string | null;
  data_source: string | null;
  is_trading_enabled: boolean | null;
  is_visible: boolean | null;
  digits: number | null;
  spread_min: number | null;
  spread_max: number | null;
};

export function createSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error(
      'Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY en las variables de entorno'
    );
  }

  return createClient(url, key);
}

export async function loadInstrumentsFromSupabase(): Promise<InstrumentConfig[]> {
  const supabase = createSupabaseClient();

  const { data, error } = await supabase
    .from('instruments')
    .select(
      `
      id,
      symbol,
      feed_symbol,
      data_source,
      is_trading_enabled,
      is_visible,
      digits,
      spread_min,
      spread_max
    `
    );

  if (error) {
    console.error('[Instruments] Error consultando Supabase:', error);
    throw error;
  }

  const rows = (data || []) as DbInstrumentRow[];

  const filtered = rows.filter(
    (row) => row.is_trading_enabled !== false && row.is_visible !== false
  );

  const instruments: InstrumentConfig[] = filtered
    .map((row) => {
      const providerSymbol = row.feed_symbol || row.symbol;
      const dataSource = (row.data_source || 'twelvedata').toLowerCase();

      if (!providerSymbol) return null;

      const digits = Number(row.digits ?? 0) || 5; // default 5 si no hay nada
      const spreadMinPips =
        row.spread_min !== null && row.spread_min !== undefined
          ? Number(row.spread_min)
          : null;
      const spreadMaxPips =
        row.spread_max !== null && row.spread_max !== undefined
          ? Number(row.spread_max)
          : null;

      return {
        id: row.id,
        symbol: row.symbol,
        providerSymbol,
        dataSource,
        digits,
        spreadMinPips,
        spreadMaxPips,
      };
    })
    .filter(Boolean) as InstrumentConfig[];

  console.log(
    '[Instruments] Cargados desde Supabase:',
    instruments.map(
      (i) =>
        `${i.symbol} -> ${i.providerSymbol} [${i.dataSource}] digits=${i.digits} spread_min=${i.spreadMinPips} spread_max=${i.spreadMaxPips}`
    )
  );

  return instruments;
}
