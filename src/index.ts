// src/index.ts
import { PriceEngine } from './priceEngine';
import { createHttpServer } from './httpServer';
import { startWebsocketServer } from './websocketServer';
import { startDummyProvider } from './providers/dummyProvider';
import { startTwelveDataProvider } from './providers/twelveDataProvider';
import { loadInstrumentsFromSupabase, InstrumentConfig } from './config/instruments';
import { startQuotesPersister } from './quotesPersister';
import 'dotenv/config';

type ProviderName = 'dummy' | 'twelvedata';

function startProvider(
  name: ProviderName,
  engine: PriceEngine,
  instruments: InstrumentConfig[]
) {
  switch (name) {
    case 'twelvedata':
      console.log('[Main] Usando provider: TwelveData');
      startTwelveDataProvider(engine, instruments);
      break;

    case 'dummy':
    default:
      console.log('[Main] Usando provider: Dummy');
      startDummyProvider(engine, instruments);
      break;
  }
}

async function main() {
  const PORT = Number(process.env.PORT || 5055);
  const providerEnv = (process.env.PRICE_PROVIDER || 'dummy') as ProviderName;

  // 1) Cargar instrumentos desde Supabase
  const instruments = await loadInstrumentsFromSupabase();
  if (!instruments.length) {
    throw new Error('No se cargó ningún instrumento desde Supabase');
  }

  // 2) Crear engine
  const engine = new PriceEngine();

  // 👉 NUEVO: empezar a guardar precios en instrument_quotes
  startQuotesPersister(engine, instruments);

  // 3) HTTP Server (Fastify)
  const app = createHttpServer(engine);
  await app.listen({ port: PORT, host: '0.0.0.0' });
  console.log(`[PriceEngine] HTTP escuchando en http://localhost:${PORT}`);

  // 4) WebSocket interno
  startWebsocketServer(app.server, engine);
  console.log(`[WS] WebSocket escuchando en ws://localhost:${PORT}/stream`);

  // 5) Keep-alive: evita que Render (plan Free) duerma el servicio
  setInterval(() => {
    fetch(`http://localhost:${PORT}/health`).catch(() => {});
  }, 9 * 60 * 1000); // cada 9 minutos

  // 6) Provider real
  startProvider(providerEnv, engine, instruments);
}

main().catch((err) => {
  console.error('Error al iniciar PriceEngine:', err);
  process.exit(1);
});
