// src/providers/twelveDataProvider.ts
import WebSocket from 'ws';
import { PriceEngine } from '../priceEngine';
import {
  InstrumentConfig,
  loadInstrumentsFromSupabase,
} from '../config/instruments';

const TWELVE_WS_BASE = 'wss://ws.twelvedata.com/v1/quotes/price';

// pipSize según digits:
// digits=5  -> pip=0.0001
// digits=4  -> pip=0.001
// digits=3  -> pip=0.01
function pipSizeFromDigits(digits: number): number {
  if (!digits || digits <= 0) return 0;
  return Math.pow(10, -(digits - 1));
}

function roundToDigits(price: number, digits: number): number {
  if (!Number.isFinite(price)) return price;
  if (!digits || digits < 0) return price;
  const factor = Math.pow(10, digits);
  return Math.round(price * factor) / factor;
}

function applySpreadMarkup(
  inst: InstrumentConfig,
  bidRaw: number,
  askRaw: number
): { bid: number; ask: number; spreadApplied: number } {
  const digits = inst.digits || 0;
  const pipSize = pipSizeFromDigits(digits);

  const rawSpread = askRaw - bidRaw;

  let minSpread = 0;
  let maxSpread = Infinity;

  if (pipSize > 0 && inst.spreadMinPips != null) {
    minSpread = inst.spreadMinPips * pipSize;
  }
  if (pipSize > 0 && inst.spreadMaxPips != null) {
    maxSpread = inst.spreadMaxPips * pipSize;
  }

  let targetSpread = rawSpread;

  // Garantizar al menos el spread mínimo configurado
  if (minSpread > 0) {
    targetSpread = Math.max(targetSpread, minSpread);
  }

  // Opcional: no pasarse del spread_max si está definido
  if (maxSpread !== Infinity) {
    targetSpread = Math.min(targetSpread, maxSpread);
  }

  if (!Number.isFinite(targetSpread) || targetSpread <= 0) {
    // fallback a spread crudo
    targetSpread = rawSpread > 0 ? rawSpread : 0;
  }

  // Centramos el spread alrededor del mid
  const mid = (bidRaw + askRaw) / 2 || bidRaw || askRaw;
  let bid = mid - targetSpread / 2;
  let ask = mid + targetSpread / 2;

  // Redondear al número de dígitos del instrumento
  bid = roundToDigits(bid, digits);
  ask = roundToDigits(ask, digits);

  return { bid, ask, spreadApplied: ask - bid };
}

export function startTwelveDataProvider(
  engine: PriceEngine,
  initialInstruments: InstrumentConfig[]
) {
  const apiKey = process.env.TWELVE_DATA_API_KEY;

  if (!apiKey) {
    console.error('[TwelveData] Falta TWELVE_DATA_API_KEY en variables de entorno');
    throw new Error('TWELVE_DATA_API_KEY is required');
  }

  let twelveInstruments: InstrumentConfig[] = initialInstruments.filter(
    (i) => i.dataSource.toLowerCase() === 'twelvedata'
  );

  const subscribedSymbols = new Set<string>();

  let ws: WebSocket | null = null;
  let heartbeatInterval: NodeJS.Timeout | null = null;
  let reconnectTimeout: NodeJS.Timeout | null = null;
  let reloadInterval: NodeJS.Timeout | null = null;

  const wsUrl = `${TWELVE_WS_BASE}?apikey=${apiKey}`;

  const sendHeartbeat = () => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ action: 'heartbeat' }));
    }
  };

  const clearTimers = () => {
    if (heartbeatInterval) {
      clearInterval(heartbeatInterval);
      heartbeatInterval = null;
    }
    if (reconnectTimeout) {
      clearTimeout(reconnectTimeout);
      reconnectTimeout = null;
    }
    if (reloadInterval) {
      clearInterval(reloadInterval);
      reloadInterval = null;
    }
  };

  const scheduleReconnect = () => {
    if (reconnectTimeout) return;
    console.log('[TwelveData] Reintentando conexión en 5s...');
    reconnectTimeout = setTimeout(() => {
      reconnectTimeout = null;
      connect();
    }, 5000);
  };

  const subscribeMissingSymbols = () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    const missing = twelveInstruments
      .map((i) => i.providerSymbol)
      .filter((sym) => !!sym && !subscribedSymbols.has(sym));

    if (!missing.length) return;

    console.log('[TwelveData] Suscribiendo nuevos símbolos:', missing);

    ws.send(
      JSON.stringify({
        action: 'subscribe',
        params: {
          symbols: missing.join(','),
        },
      })
    );
  };

  const reloadInstrumentsFromSupabase = async () => {
    try {
      const all = await loadInstrumentsFromSupabase();
      const updated = all.filter(
        (i) => i.dataSource.toLowerCase() === 'twelvedata'
      );

      const oldSet = new Set(twelveInstruments.map((i) => i.providerSymbol));
      const newSet = new Set(updated.map((i) => i.providerSymbol));

      const added: string[] = [];
      for (const s of newSet) {
        if (!oldSet.has(s)) added.push(s);
      }

      if (added.length) {
        console.log(
          '[TwelveData] Detectados instrumentos nuevos en Supabase:',
          added
        );
      }

      twelveInstruments = updated;

      subscribeMissingSymbols();
    } catch (err) {
      console.error('[TwelveData] Error recargando instrumentos desde Supabase:', err);
    }
  };

  const connect = () => {
    console.log('[TwelveData] Conectando a', wsUrl);
    ws = new WebSocket(wsUrl);

    ws.on('open', () => {
      console.log(
        '[TwelveData] Conexión abierta. Suscribiendo instrumentos actuales...'
      );

      if (heartbeatInterval) clearInterval(heartbeatInterval);
      heartbeatInterval = setInterval(sendHeartbeat, 10_000);

      if (!reloadInterval) {
        reloadInterval = setInterval(reloadInstrumentsFromSupabase, 30_000);
      }

      subscribeMissingSymbols();
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.event === 'subscribe-status') {
          if (msg.status === 'ok') {
            const ok = Array.isArray(msg.success) ? msg.success : [];
            for (const item of ok) {
              const sym = item.symbol as string;
              if (sym) subscribedSymbols.add(sym);
            }

            console.log(
              '[TwelveData] Suscripción OK:',
              ok.map((s: any) => s.symbol)
            );
          } else {
            console.error('[TwelveData] Error en suscripción:', msg);
          }
          return;
        }

        if (msg.event === 'heartbeat') {
          return;
        }

        if (msg.event === 'price') {
          const providerSymbol = msg.symbol as string | undefined;
          if (!providerSymbol) return;

          const inst = twelveInstruments.find(
            (i) => i.providerSymbol === providerSymbol
          );
          if (!inst) return;

          const bidRaw = Number(msg.bid ?? msg.price);
          const askRaw = Number(msg.ask ?? msg.price);

          if (!Number.isFinite(bidRaw) || !Number.isFinite(askRaw)) return;

          const { bid, ask, spreadApplied } = applySpreadMarkup(
            inst,
            bidRaw,
            askRaw
          );

          // Opcional: log
          // console.log(`[${inst.symbol}] raw=${bidRaw}/${askRaw} broker=${bid}/${ask} spread=${spreadApplied}`);

          engine.updatePrice(inst.symbol, bid, ask);
          return;
        }
      } catch (err) {
        console.error('[TwelveData] Error parseando mensaje WS:', err);
      }
    });

    ws.on('close', (code, reason) => {
      console.warn('[TwelveData] Conexión cerrada:', code, reason.toString());
      clearTimers();
      scheduleReconnect();
    });

    ws.on('error', (err) => {
      console.error('[TwelveData] Error WebSocket:', err);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    });
  };

  reloadInstrumentsFromSupabase().finally(() => {
    connect();
  });
}
