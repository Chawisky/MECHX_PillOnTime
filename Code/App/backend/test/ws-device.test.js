// Vrai ESP32 en WebSocket (DEVICE_MODE=ws). Le test joue le rôle de l'ESP32 :
// il se connecte à /ws/device?token=…, reçoit CMD et répond comme esp32_wifi.ino.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { startServer, appClient, connect, waitFor } from './helpers.js';

let srv, app;
beforeEach(async () => {
  srv = await startServer({ deviceMode: 'ws', deviceToken: 'secret' });
  app = await appClient(srv);
});
afterEach(async () => {
  app.close();
  await srv.stop();
});

/**
 * Faux ESP32 : répond à CMD:a,b,c par ACK, un PROG par pilule (moteur C non branché) suivi
 * du nouveau stock (STOCK), puis DONE. Au départ il ne connaît pas son stock (STOCK:-1,-1,-1) :
 * le serveur le lui donne (STK).
 */
async function fakeEsp32({ split = false } = {}) {
  const ws = await connect(srv.ws('/ws/device?token=secret'));
  const received = [];
  const stock = [-1, -1, -1];
  ws.on('message', (m) => {
    for (const line of String(m).trim().split('\n')) onLine(line);
  });
  function onLine(line) {
    const stk = /^STK:([ABC]),(\d+)$/.exec(line);
    if (stk) stock['ABC'.indexOf(stk[1])] = +stk[2];
    if (/^(TIME|NEXT|STK):/.test(line)) return; // informations et synchro du stock : testées ailleurs
    received.push(line);
    const q = /^CMD:(\d+),(\d+),(\d+)$/.exec(line)?.slice(1).map(Number);
    if (!q) return;
    let out = `ACK:${q.join(',')}\n`;
    q.forEach((n, i) => {
      const nom = 'ABC'[i];
      if (n > 0 && i === 2) out += `SKIP:${nom}\n`;
      else for (let k = 1; k <= n; k++) out += `PROG:${nom},${k},${n}\nSTOCK:${stock.map((s, j) => (j === i ? (stock[i] -= 1) : s)).join(',')}\n`;
    });
    out += 'DONE\n';
    if (split) {
      // Le texte arrive en morceaux coupés au milieu des lignes : le serveur doit les recoller.
      // (Chaque morceau contient au moins un '\n' : un message sans '\n' compte comme une ligne entière.)
      for (let i = 0; i < out.length; ) {
        let j = i + 7;
        while (j < out.length && !out.slice(i, j).includes('\n')) j++;
        ws.send(out.slice(i, j));
        i = j;
      }
    } else ws.send(out);
  }
  ws.send('READY\nSTOCK:-1,-1,-1\n');
  return { ws, received };
}

describe('ESP32 réel (WebSocket)', () => {
  it('hors ligne au départ : distribution refusée (503) et notée en erreur', async () => {
    expect((await srv.api('GET', '/api/state')).body.device).toMatchObject({ mode: 'ws', connected: false });
    const res = await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] });
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/pas connecté/);
    expect((await srv.api('GET', '/api/history')).body[0]).toMatchObject({ type: 'error', delivered: [0, 0, 0] });
  });

  it('refuse un mauvais jeton (401)', async () => {
    await expect(connect(srv.ws('/ws/device?token=faux'))).rejects.toThrow(/401/);
    await expect(connect(srv.ws('/ws/device'))).rejects.toThrow(/401/);
    expect(srv.device.state().connected).toBe(false);
  });

  it('connexion, distribution complète, déconnexion', async () => {
    const esp = await fakeEsp32();
    expect(await app.wait('device.state', (s) => s.connected)).toMatchObject({ mode: 'ws', connected: true });
    await app.wait('serial', (p) => p.lines.some((l) => l.txt === 'READY'));

    expect((await srv.api('POST', '/api/dispense', { qty: [2, 1, 1] })).status).toBe(202);
    const end = await app.wait('dispense.end');
    expect(end).toMatchObject({ phase: 'done', delivered: [2, 1, 0], skips: [2] });
    expect(esp.received).toEqual(['CMD:2,1,1']);
    const { reservoirs } = (await srv.api('GET', '/api/state')).body;
    expect(reservoirs.map((r) => r.stock)).toEqual([22, 13, 30]);

    esp.ws.close();
    expect(await app.wait('device.state', (s) => !s.connected)).toMatchObject({ connected: false });
  });

  it('recolle les lignes arrivées en morceaux', async () => {
    await fakeEsp32({ split: true });
    await waitFor(() => srv.device.state().connected);
    await srv.api('POST', '/api/dispense', { qty: [3, 0, 0] });
    expect(await app.wait('dispense.end')).toMatchObject({ phase: 'done', delivered: [3, 0, 0] });
  });

  it('une nouvelle connexion remplace l’ancienne', async () => {
    const first = await fakeEsp32();
    await waitFor(() => srv.device.state().connected);
    const closed = new Promise((r) => first.ws.once('close', r));
    const second = await fakeEsp32();
    await closed;
    expect(srv.device.state().connected).toBe(true);
    await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] });
    await app.wait('dispense.end');
    expect(second.received).toEqual(['CMD:1,0,0']);
    expect(first.received).toEqual([]);
  });

  it('ESP32 qui se tait en pleine distribution : TIMEOUT', async () => {
    const ws = await connect(srv.ws('/ws/device?token=secret'));
    ws.on('message', () => ws.send('ACK:2,0,0\nPROG:A,1,2\n')); // puis plus rien
    await waitFor(() => srv.device.state().connected);
    await srv.api('POST', '/api/dispense', { qty: [2, 0, 0] });
    expect(await app.wait('dispense.end')).toMatchObject({ phase: 'error', err: 'TIMEOUT', delivered: [1, 0, 0] });
  });
});
