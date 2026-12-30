// WebSocket /ws/app : diffusion en temps réel vers les navigateurs.
// Chaque message est du JSON { type, payload } avec type parmi :
//   device.state · dispense.update · dispense.end · reminder · data.changed · serial
//
// À la connexion, le navigateur reçoit tout de suite l'état utile :
// liaison avec l'appareil, journal série récent, distribution en cours, rappel en attente.
// Le navigateur n'envoie rien ici : les actions passent par l'API REST.

import { WebSocketServer } from 'ws';

const HEARTBEAT_MS = 30000;

export function createAppSocket({ events, device, dispenser, serialLog, scheduler, heartbeatMs = HEARTBEAT_MS }) {
  const wss = new WebSocketServer({ noServer: true });

  const send = (ws, type, payload) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type, payload }));
  };

  // Tout événement publié dans le serveur part vers tous les navigateurs connectés.
  const unsubscribe = events.subscribe((ev) => {
    const msg = JSON.stringify(ev);
    for (const ws of wss.clients) if (ws.readyState === ws.OPEN) ws.send(msg);
  });

  wss.on('connection', async (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('error', () => {});
    send(ws, 'device.state', device.state());
    send(ws, 'serial', { lines: serialLog.recent(), backlog: true });
    const d = dispenser.current();
    if (d) send(ws, 'dispense.update', d);
    const r = await scheduler.pendingReminder().catch(() => null);
    if (r) send(ws, 'reminder', r);
  });

  // Coupe les connexions mortes (onglet fermé brutalement, téléphone en veille…).
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeatMs);

  return {
    handleUpgrade(req, socket, head) {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    },
    clientCount: () => wss.clients.size,
    close() {
      clearInterval(heartbeat);
      unsubscribe();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
