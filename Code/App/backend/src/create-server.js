// Assemble tout le serveur : HTTP (API REST) + WebSocket /ws/app (navigateurs)
// + WebSocket /ws/device (vrai ESP32) + simulateur, distribution et planificateur.
// Utilisé par server.js et par les tests (qui l'écoutent sur un port libre).

import http from 'node:http';
import { createStore } from './store/index.js';
import { createEvents } from './events.js';
import { createLock } from './lock.js';
import { createDevice } from './device/index.js';
import { createSerialLog } from './serial-log.js';
import { createDispenser } from './dispenser.js';
import { createScheduler } from './scheduler.js';
import { createAppSocket } from './app-socket.js';
import { createDeviceSync } from './device-sync.js';
import { createApp } from './app.js';
import { createAuth } from './auth.js';

/**
 * @param {object} opts
 * @param {object} opts.config          voir config.js
 * @param {object} [opts.store]         store déjà créé (sinon créé d'après la config)
 * @param {() => number} [opts.now]     horloge
 * @param {object} [opts.simTiming]     durées du simulateur (tests)
 * @param {number} [opts.timeoutMs]     délai sans réponse de l'ESP32 (6 s par défaut)
 * @param {number} [opts.schedulerMs]   période du planificateur (30 s par défaut)
 */
export async function buildServer({ config, store, now = Date.now, simTiming, timeoutMs, schedulerMs } = {}) {
  store ??= await createStore(config);
  const events = createEvents();
  const lock = createLock();

  const device = createDevice(config, { store, simTiming });
  device.on('state', (s) => events.publish('device.state', s));
  const serialLog = createSerialLog({ device, events, now });
  const dispenser = createDispenser({ store, device, events, lock, now, timeoutMs });
  const scheduler = createScheduler({ store, events, lock, dispenser, now, intervalMs: schedulerMs });
  // Synchro avec l'ESP32 (stock, distributions lancées sur le boîtier, heure et prochaine prise)
  const deviceSync = createDeviceSync({ store, device, dispenser, events, lock, now });

  const auth = createAuth({ password: config.appPassword, secret: config.sessionSecret, now });
  const app = createApp({ store, events, lock, now, device, dispenser, auth, trustProxy: config.trustProxy ?? false, staticDir: config.dev ? false : config.staticDir });
  const server = http.createServer(app);
  const appSocket = createAppSocket({ events, device, dispenser, serialLog, scheduler });

  // Une seule porte d'entrée pour les WebSockets : on aiguille selon le chemin.
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/ws/app') {
      if (!auth.isAuthed(req)) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      return appSocket.handleUpgrade(req, socket, head);
    }
    if (url.pathname === '/ws/device' && device.handleUpgrade) return device.handleUpgrade(req, socket, head, url);
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
  });

  return {
    server,
    store,
    events,
    device,
    dispenser,
    scheduler,
    appSocket,
    deviceSync,

    /** Démarre l'écoute (port 0 = port libre au hasard) et renvoie le port. */
    async listen(port) {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, resolve);
      });
      device.start();
      scheduler.start();
      deviceSync.start();
      return server.address().port;
    },

    async close() {
      deviceSync.stop();
      scheduler.stop();
      dispenser.stop();
      device.stop();
      appSocket.close();
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
