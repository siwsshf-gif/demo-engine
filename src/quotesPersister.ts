// src/quotesPersister.ts
import { PriceEngine, PriceTick } from './priceEngine';
import { InstrumentConfig, createSupabaseClient } from './config/instruments';

type PendingQuote = {
  instrument_id: string;
  bid: number;
  ask: number;
  last: number;
  spread: number;
  updated_at: string;
};

export function startQuotesPersister(
  engine: PriceEngine,
  instruments: InstrumentConfig[]
) {
  const supabase = createSupabaseClient();

  // Mapa rápido: symbol -> instrument_id
  const symbolToId = new Map<string, string>();
  instruments.forEach((inst) => {
    symbolToId.set(inst.symbol, inst.id);
  });

  // Buffer en memoria de la última cotización por símbolo
  const pending = new Map<string, PendingQuote>();

  // Escuchamos todos los ticks del engine
  engine.onTick((tick: PriceTick) => {
    const instrumentId = symbolToId.get(tick.symbol);
    if (!instrumentId) return;

    const spread = tick.ask - tick.bid;

    pending.set(tick.symbol, {
      instrument_id: instrumentId,
      bid: tick.bid,
      ask: tick.ask,
      last: tick.last,
      spread,
      updated_at: new Date(tick.timestamp).toISOString(),
    });
  });

  // Cada X ms mandamos a Supabase lo que haya (throttle)
  const FLUSH_INTERVAL_MS = 1000; // 1 segundo. Puedes subirlo o bajarlo.

  setInterval(async () => {
    if (pending.size === 0) return;

    const batch = Array.from(pending.values());
    pending.clear();

    try {
      const { error } = await supabase
        .from('instrument_quotes')
        .upsert(batch, { onConflict: 'instrument_id' });

      if (error) {
        console.error('[QuotesPersister] Error guardando en instrument_quotes:', error);
      }
    } catch (err) {
      console.error('[QuotesPersister] Error inesperado al guardar quotes:', err);
    }
  }, FLUSH_INTERVAL_MS);

  console.log(
    '[QuotesPersister] Iniciado. Guardando último precio en instrument_quotes cada',
    FLUSH_INTERVAL_MS,
    'ms cuando haya cambios.'
  );
}
