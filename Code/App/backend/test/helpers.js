// Outils communs aux tests "temps réel" : serveur complet sur un port libre,
// client WebSocket qui enregistre les événements, attente d'une condition.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { createJsonStore } from '../src/store/json-store.js';
import { buildServer } from '../src/create-server.js';

/** Simulateur accéléré : 20 ms par pilule au lieu de 940. */
export const FAST_SIM = { boot: 5, ack: 5, pill: 20, pause: 10, skip: 5, done: 5 };

/** Attend que `fn()` renvoie une valeur "vraie" (ou échoue après `ms`). */
export async function waitFor(fn, ms = 2000, label = 'condition') {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Délai dépassé en attendant : ${label}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/**
 * Démarre un serveur complet avec un db.json temporaire.
 * @param {object} [opts]  config (deviceMode, deviceToken), now, timeoutMs…
 */
export async function startServer({ deviceMode = 'sim', deviceToken = 'secret', appPassword = '', now = Date.now, timeoutMs = 200, schedulerMs = 60000 } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'distributeur-rt-'));
  const store = await createJsonStore(path.join(dir, 'db.json'), { now });
  const config = { store: 'json', deviceMode, deviceToken, appPassword };
  const srv = await buildServer({ config, store, now, simTiming: FAST_SIM, timeoutMs, schedulerMs });
  const port = await srv.listen(0);
  const base = `http://localhost:${port}`;
  return {
    ...srv,
    port,
    base,
    ws: (p) => `ws://localhost:${port}${p}`,
    /** Petit client REST (fetch est intégré à Node 18+). */
    async api(method, url, body, headers = {}) {
      const res = await fetch(base + url, {
        method,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: await res.json(), headers: res.headers };
    },
    async stop() {
      await srv.close();
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); // Windows : fichier parfois encore ouvert
    },
  };
}

/**
 * Ouvre une connexion WebSocket et attend qu'elle soit ouverte (ou refusée).
 * `onMessage` est branché AVANT l'ouverture : les premiers messages du serveur peuvent
 * arriver dans le même paquet réseau que la réponse d'ouverture.
 */
export function connect(url, onMessage, options) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options);
    if (onMessage) ws.on('message', onMessage);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

/** "Navigateur" connecté à /ws/app qui garde tous les événements reçus. */
export async function appClient(srv) {
  const events = [];
  const ws = await connect(srv.ws('/ws/app'), (m) => events.push(JSON.parse(String(m))));
  return {
    ws,
    events,
    of: (type) => events.filter((e) => e.type === type).map((e) => e.payload),
    wait: (type, pred = () => true, ms) => waitFor(() => events.find((e) => e.type === type && pred(e.payload))?.payload, ms, type),
    close: () => ws.close(),
  };
}
