export type PriceTick = {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  timestamp: number;
};

export class PriceEngine {
  private prices = new Map<string, PriceTick>();
  private listeners: ((tick: PriceTick) => void)[] = [];

  updatePrice(symbol: string, bid: number, ask: number) {
    const now = Date.now();
    const last = (bid + ask) / 2;

    const tick: PriceTick = { symbol, bid, ask, last, timestamp: now };
    this.prices.set(symbol, tick);

    this.listeners.forEach((fn) => fn(tick));
  }

  getAllPrices() {
    return Array.from(this.prices.values());
  }

  getPrice(symbol: string) {
    return this.prices.get(symbol);
  }

  onTick(listener: (tick: PriceTick) => void) {
    this.listeners.push(listener);
  }
}
