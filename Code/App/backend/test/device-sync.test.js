// Synchro avec l'ESP32 (le « cerveau ») : le test joue l'ESP32.
// Il envoie START, STOCK, OFF, et reçoit TIME, NEXT et STK.

import { describe, it, expect, afterEach } from 'vitest';
import { startServer, appClient, connect, waitFor } from './helpers.js';

let srv, app, esp;
afterEach(async () => {
  esp?.ws.close();
  app?.close();
  await srv?.stop();
});

/** Démarre le serveur (mode ws) avec une horloge partant de `start`, et connecte un faux ESP32. */
async function setup(start, reply = () => '') {
  const offset = start - Date.now();
  srv = await startServer({ deviceMode: 'ws', now: () => Date.now() + offset });
  app = await appClient(srv);
  esp = await connectEsp(reply);
  return esp;
}

/** Faux ESP32. `reply(q)` : texte renvoyé à une commande CMD:a,b,c de l'app. */
async function connectEsp(reply = () => '') {
  const received = [];
  const ws = await connect(srv.ws('/ws/device?token=secret'), (m) => {
    const line = String(m).trim();
    received.push(line);
    const q = /^CMD:(\d+),(\d+),(\d+)$/.exec(line)?.slice(1).map(Number);
    if (q) ws.send(reply(q));
  });
  await waitFor(() => srv.device.state().connected);
  return { ws, received, send: (l) => ws.send(l + '\n'), wait: (pred, label) => waitFor(() => received.find(pred), 2000, label) };
}

const at = (h, m) => new Date(2026, 2, 2, h, m).getTime(); // lundi 2 mars 2026
const stocks = async () => (await srv.api('GET', '/api/state')).body.reservoirs.map((r) => r.stock);
const history = async () => (await srv.api('GET', '/api/history')).body;

describe('informations pour l’écran', () => {
  it('à la connexion : heure et prochaine prise', async () => {
    await setup(at(10, 0));
    expect(await esp.wait((l) => l.startsWith('TIME:'))).toBe('TIME:10:00');
    expect(await esp.wait((l) => l.startsWith('NEXT:'))).toMatch(/^NEXT:12:00,1,0,0,\w+@2026-03-02$/);
  });

  it('prise due : c’est elle qui est annoncée', async () => {
    await setup(at(12, 10));
    expect(await esp.wait((l) => l.startsWith('NEXT:'))).toMatch(/^NEXT:12:00,1,0,0,\w+@2026-03-02$/);
  });

  it('plus rien aujourd’hui : NEXT:NONE', async () => {
    await setup(at(23, 0));
    expect(await esp.wait((l) => l.startsWith('NEXT:'))).toBe('NEXT:NONE');
  });

  it('agenda modifié : la nouvelle prochaine prise est envoyée tout de suite', async () => {
    await setup(at(10, 0));
    await esp.wait((l) => l.startsWith('NEXT:12:00,1,0,0,'));
    await srv.api('POST', '/api/series', { date: '2026-03-02', time: '11:00', qty: [0, 2, 0], rep: { type: 'none' } });
    expect(await esp.wait((l) => l.startsWith('NEXT:11:00,0,2,0,'), 'NEXT 11:00')).toBeTruthy();
  });

  it('ces messages ne remplissent pas le journal série', async () => {
    await setup(at(10, 0));
    esp.send('STOCK:-1,-1,-1');
    await esp.wait((l) => l.startsWith('STK:'));
    const serial = app.of('serial').flatMap((p) => p.lines).map((l) => l.txt);
    expect(serial.some((t) => /^(TIME|NEXT|STK):/.test(t))).toBe(false);
  });
});

describe('stock : l’ESP32 le tient, l’app le recharge', () => {
  it('ESP32 qui ne connaît pas son stock (-1) : le serveur le lui donne', async () => {
    await setup(at(10, 0));
    esp.send('STOCK:-1,5,-1');
    expect(await esp.wait((l) => l === 'STK:A,24')).toBeTruthy();
    expect(await esp.wait((l) => l === 'STK:C,30')).toBeTruthy();
    await waitFor(async () => (await stocks())[1] === 5, 2000, 'stock B');
    expect(esp.received.some((l) => l.startsWith('STK:B'))).toBe(false);
  });

  it('STOCK envoyé par l’ESP32 (pilules vues, stock corrigé sur le boîtier) : enregistré', async () => {
    await setup(at(10, 0));
    esp.send('STOCK:24,14,30');
    esp.send('STOCK:20,14,7');
    await waitFor(async () => String(await stocks()) === '20,14,7', 2000, 'stock');
    expect(esp.received.some((l) => l.startsWith('STK:'))).toBe(false);
  });

  it('recharge dans l’app : envoyée tout de suite à l’ESP32', async () => {
    await setup(at(10, 0));
    esp.send('STOCK:24,14,30');
    await new Promise((r) => setTimeout(r, 50)); // laisse le temps à la synchro
    await srv.api('PUT', '/api/reservoirs/1', { stock: 40 });
    expect(await esp.wait((l) => l === 'STK:B,40', 'STK B')).toBeTruthy();
  });

  it('recharge dans l’app pendant que l’ESP32 était hors ligne : l’app l’emporte au retour', async () => {
    await setup(at(10, 0));
    esp.send('STOCK:24,14,30');
    await new Promise((r) => setTimeout(r, 50));
    esp.ws.close();
    await waitFor(() => !srv.device.state().connected);
    await srv.api('PUT', '/api/reservoirs/1', { stock: 40 });

    // Hors ligne, l'ESP32 a distribué 2 pilules A : il revient avec A=22 et l'ancien B=14
    esp = await connectEsp();
    esp.send('STOCK:22,14,30');
    expect(await esp.wait((l) => l === 'STK:B,40', 'STK B')).toBeTruthy();
    await waitFor(async () => String(await stocks()) === '22,40,30', 2000, 'stock');
  });
});

describe('distribution lancée sur le boîtier (START)', () => {
  it('suivie dans l’app et notée « boîtier » ; aucune commande envoyée', async () => {
    await setup(at(10, 0));
    esp.send('START:2,0,0\nPROG:A,1,2\nSTOCK:23,14,30\nPROG:A,2,2\nSTOCK:22,14,30\nDONE');
    const end = await app.wait('dispense.end');
    expect(end).toMatchObject({ phase: 'done', qty: [2, 0, 0], delivered: [2, 0, 0], source: 'device', ack: true });
    expect((await history())[0]).toMatchObject({ type: 'manual', source: 'device', delivered: [2, 0, 0] });
    expect(await stocks()).toEqual([22, 14, 30]);
    expect(esp.received.some((l) => l.startsWith('CMD:'))).toBe(false);
  });

  it('prochaine prise (avec sa clé) : notée « prise » ; la suivante est annoncée', async () => {
    await setup(at(12, 10));
    const key = (await esp.wait((l) => l.startsWith('NEXT:12:00'))).split(',')[4];
    esp.send(`START:1,0,0,${key}\nPROG:A,1,1\nDONE`);
    await app.wait('dispense.end');
    expect((await history())[0]).toMatchObject({ type: 'dose', key, source: 'device', sched: at(12, 0) });
    expect(await esp.wait((l) => l.startsWith('NEXT:20:00,0,2,0,'), 'NEXT 20:00')).toBeTruthy();
  });

  it('pendant une commande de l’app : celle-ci échoue (ERR:BUSY), celle du boîtier continue', async () => {
    await setup(at(10, 0), () => ''); // l'ESP32 n'a pas encore répondu à la CMD
    expect((await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] })).status).toBe(202);
    esp.send('START:0,2,0\nERR:BUSY\nPROG:B,1,2\nPROG:B,2,2\nDONE');
    const first = await app.wait('dispense.end');
    expect(first).toMatchObject({ phase: 'error', err: 'ERR:BUSY', source: 'app' });
    const second = await app.wait('dispense.end', (e) => e.source === 'device');
    expect(second).toMatchObject({ phase: 'done', delivered: [0, 2, 0] });
  });
});

describe('distributions faites hors ligne (OFF)', () => {
  it('prise de l’agenda : notée « prise » à la bonne heure (stock : géré par STOCK)', async () => {
    await setup(at(12, 30));
    const next = await esp.wait((l) => l.startsWith('NEXT:12:00'));
    const key = next.split(',')[4];
    esp.send(`OFF:1,0,0,1200,${key}`); // faite il y a 20 min (12:10), transmise à 12:30
    const h = await waitFor(async () => (await history()).find((x) => x.offline), 2000, 'historique');
    expect(h).toMatchObject({ type: 'dose', key, delivered: [1, 0, 0], source: 'device', offline: true });
    expect(Math.abs(h.t - at(12, 10))).toBeLessThan(5000); // horodatée à 12:10 (l'horloge du test avance)
    expect(await stocks()).toEqual([24, 14, 30]); // OFF ne touche pas au stock
  });

  it('prise « manquée » entre-temps : la distribution hors ligne l’emporte', async () => {
    await setup(at(14, 0));
    const occ = (await srv.api('GET', '/api/occurrences?from=2026-03-02&to=2026-03-03')).body.find((o) => o.time === '12:00');
    // Le serveur, sans nouvelles du boîtier, a noté la prise « manquée » à 13:00
    await srv.store.addHistory({ id: 'm1', t: at(13, 0), type: 'missed', key: occ.key, qty: occ.qty });
    expect((await srv.api('GET', `/api/occurrences/${encodeURIComponent(occ.key)}`)).body.status).toBe('missed');
    esp.send(`OFF:1,0,0,6600,${occ.key}`); // faite à 12:10
    await waitFor(async () => (await srv.api('GET', `/api/occurrences/${encodeURIComponent(occ.key)}`)).body.status === 'taken', 2000, 'prise');
  });

  it('distribution manuelle hors ligne', async () => {
    await setup(at(10, 0));
    esp.send('OFF:0,2,0,60');
    const h = await waitFor(async () => (await history()).find((x) => x.offline), 2000, 'historique');
    expect(h).toMatchObject({ type: 'manual', delivered: [0, 2, 0] });
    expect(Math.abs(h.t - (at(10, 0) - 60000))).toBeLessThan(5000);
  });
});

describe('essais ratés (MISS), déblocage (JAM), réservoir vide (EMPTY)', () => {
  it('comptés et notés dans l’historique', async () => {
    // A : 1 essai raté puis la pilule tombe · B : 3 essais ratés, déblocage, dernier essai raté -> EMPTY
    await setup(at(10, 0), () => 'ACK:1,1,0\nMISS:A,1,3\nPROG:A,1,1\nMISS:B,1,3\nMISS:B,2,3\nMISS:B,3,3\nJAM:B\nEMPTY:B\nDONE\n');
    expect((await srv.api('POST', '/api/dispense', { qty: [1, 1, 0] })).status).toBe(202);
    const end = await app.wait('dispense.end');
    expect(end).toMatchObject({ phase: 'done', delivered: [1, 0, 0], misses: [1, 3, 0], jams: [0, 1, 0], empties: [1] });
    expect((await history())[0]).toMatchObject({ misses: [1, 3, 0], jams: [0, 1, 0], empties: [1] });
  });
});
