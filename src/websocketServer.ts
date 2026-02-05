import { WebSocketServer, WebSocket } from 'ws';
import { Server } from 'http';
import { PriceEngine, PriceTick } from './priceEngine';

type Client = {
  socket: WebSocket;
  subscribedSymbols: Set<string>;
};
export function startWebsocketServer(httpServer: Server, engine: PriceEngine) {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/stream',
  });
  console.log('[WS] WebSocket server escuchando en /stream');
  const clients = new Set<Client>();
  wss.on('connection', (ws: WebSocket) => {
    const client: Client = { socket: ws, subscribedSymbols: new Set() };
    clients.add(client);
    console.log('[WS] Cliente conectado. Total:', clients.size);
    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(String(data));

        if (msg.type === 'subscribe' && Array.isArray(msg.symbols)) {
          client.subscribedSymbols = new Set(msg.symbols.map(String));
          console.log('[WS] Cliente suscrito a:', [...client.subscribedSymbols]);
        }
      } catch (err) {
        console.error('[WS] Error parseando mensaje:', err);
      }
    });
    ws.on('close', () => {
      clients.delete(client);
      console.log('[WS] Cliente desconectado. Total:', clients.size);
    });
    // Enviar snapshot inicial
    ws.send(JSON.stringify({
      type: 'prices',
      data: engine.getAllPrices(),
    }));
  });
  // Enviar ticks a los clientees
  engine.onTick((tick: PriceTick) => {
    for (const client of clients) {
      if (client.socket.readyState !== WebSocket.OPEN) continue;

      if (
        client.subscribedSymbols.size === 0 ||
        client.subscribedSymbols.has(tick.symbol)
      ) {
        client.socket.send(JSON.stringify({
          type: 'price',
          data: [tick],
        }));
      }
    }
  });
}
