// src/providers/dummyProvider.ts
import { InstrumentConfig } from '../config/instruments';
import { PriceEngine } from '../priceEngine';

export function startDummyProvider(
  engine: PriceEngine,
  instruments: InstrumentConfig[]
) {
  console.log('[DummyProvider] Iniciando feed simulado...');

  const base: Record<string, number> = {};

  instruments.forEach((inst) => {
    base[inst.symbol] = Math.random() + 1;
  });

  setInterval(() => {
    instruments.forEach((inst) => {
      const mid = base[inst.symbol] + (Math.random() - 0.5) * 0.001;
      base[inst.symbol] = mid;

      const spread = 0.0002;
      const bid = Number((mid - spread / 2).toFixed(5));
      const ask = Number((mid + spread / 2).toFixed(5));

      engine.updatePrice(inst.symbol, bid, ask);
    });
  }, 500);
}
