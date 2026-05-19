import Fastify from 'fastify';
import cors from '@fastify/cors';
import { PriceEngine } from './priceEngine';

export function createHttpServer(engine: PriceEngine) {
  const app = Fastify({ logger: false });

  // CORS para que Vue (5173, etc.) pueda llamar al 5055
  app.register(cors, {
    origin: '*',
  });

  app.get('/health', async () => {
    return { ok: true };
  });

  app.get('/prices', async () => {
    return engine.getAllPrices();
  });

  app.get('/prices/:symbol', async (request, reply) => {
    const symbol = (request.params as any).symbol.toUpperCase();
    const tick = engine.getPrice(symbol);

    if (!tick) {
      reply.code(404);
      return { error: 'Symbol not found' };
    }
    return tick;
  });

  return app;
}
