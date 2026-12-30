// Distribution de bout en bout avec l'ESP32 simulé :
// POST /api/dispense -> CMD -> ACK / PROG / SKIP / DONE -> stock, historique, événements /ws/app.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { startServer, appClient, waitFor } from './helpers.js';

// Horloge qui avance normalement mais part du lundi 2 mars 2026 à 12:10 (prise de 12:00 "due").
const T0 = new Date(2026, 2, 2, 12, 10).getTime();
let offset;
const now = () => Date.now() + offset;

let srv, app;
beforeEach(async () => {
  offset = T0 - Date.now();
  srv = await startServer({ now });
  app = await appClient(srv);
  await app.wait('serial', (p) => p.lines.some((l) => l.txt === 'READY'));
});
afterEach(async () => {
  app.close();
  await srv.stop();
});

const stockOf = async (i) => (await srv.api('GET', '/api/state')).body.reservoirs[i].stock;
const seriesId = async (time) => (await srv.store.getSeries()).find((s) => s.time === time).id;

describe('POST /api/dispense (manuel)', () => {
  it('ACK, PROG, SKIP:C puis DONE ; le stock de A baisse de 2', async () => {
    const res = await srv.api('POST', '/api/dispense', { qty: [2, 0, 1] });
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ qty: [2, 0, 1], phase: 'run', delivered: [0, 0, 0] });

    const end = await app.wait('dispense.end');
    expect(end).toMatchObject({ phase: 'done', err: '', delivered: [2, 0, 0], skips: [2] });

    // Le journal série montre les échanges, dans l'ordre
    const serial = app.of('serial').flatMap((p) => p.lines).map((l) => `${l.dir} ${l.txt}`);
    const from = serial.indexOf('out CMD:2,0,1');
    expect(serial.slice(from)).toEqual(['out CMD:2,0,1', 'in ACK:2,0,1', 'in PROG:A,1,2', 'in STOCK:23,14,30', 'in PROG:A,2,2', 'in STOCK:22,14,30', 'in SKIP:C', 'in DONE']);

    // Les mises à jour de progression sont arrivées
    expect(app.of('dispense.update').map((u) => u.delivered[0])).toEqual(expect.arrayContaining([0, 1, 2]));

    expect(await stockOf(0)).toBe(22); // 24 - 2, envoyé par l'ESP32 (STOCK)
    expect(await stockOf(2)).toBe(30); // C : moteur non branché, stock intact
    const [h] = (await srv.api('GET', '/api/history')).body;
    expect(h).toMatchObject({ type: 'manual', qty: [2, 0, 1], delivered: [2, 0, 0], skips: [2] });
    expect(h.key).toBeUndefined();
    expect((await srv.api('GET', '/api/state')).body.dispense).toBe(null);
  });

  it('une seule distribution à la fois (409)', async () => {
    // ESP32 muet : la distribution reste « en cours » jusqu'au délai (200 ms en test)
    await srv.api('PUT', '/api/settings', { simFail: 'silent' });
    expect((await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] })).status).toBe(202);
    const second = await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] });
    expect(second.status).toBe(409);
    expect(second.body.error).toMatch(/déjà en cours/);
    expect((await srv.api('GET', '/api/state')).body.dispense).toMatchObject({ phase: 'run' });
    await app.wait('dispense.end');
  });

  it('valide la demande', async () => {
    expect((await srv.api('POST', '/api/dispense', { qty: [11, 0, 0] })).status).toBe(400);
    expect((await srv.api('POST', '/api/dispense', {})).status).toBe(400);
    expect((await srv.api('POST', '/api/dispense', { qty: [0, 0, 0] })).body.error).toMatch(/Rien à distribuer/);
    await srv.api('PUT', '/api/reservoirs/0', { active: false });
    expect((await srv.api('POST', '/api/dispense', { qty: [3, 0, 0] })).status).toBe(400); // réservoir inactif = 0
  });

  it('le stock signalé bas à la fin', async () => {
    await srv.api('PUT', '/api/reservoirs/0', { stock: 7 });
    await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] });
    expect(await app.wait('dispense.end')).toMatchObject({ low: ['Doliprane'] }); // 6 <= seuil 6
  });
});

describe('pannes', () => {
  it('ESP32 muet : NO_RESPONSE, rien n’est décompté', async () => {
    await srv.api('PUT', '/api/settings', { simFail: 'silent' });
    await srv.api('POST', '/api/dispense', { qty: [2, 0, 0] });
    const end = await app.wait('dispense.end');
    expect(end).toMatchObject({ phase: 'error', err: 'NO_RESPONSE', ack: false });
    expect(end.errText).toMatch(/Aucune réponse/);
    expect(await stockOf(0)).toBe(24);
    expect((await srv.api('GET', '/api/history')).body[0]).toMatchObject({ type: 'error', note: end.errText });
  });

  it('blocage après la 1re pilule : TIMEOUT, une pilule décomptée', async () => {
    await srv.api('PUT', '/api/settings', { simFail: 'stall' });
    await srv.api('POST', '/api/dispense', { qty: [2, 0, 0] });
    const end = await app.wait('dispense.end');
    expect(end).toMatchObject({ phase: 'error', err: 'TIMEOUT', ack: true, delivered: [1, 0, 0] });
    expect(await stockOf(0)).toBe(23);
  });

  it('commande refusée : ERR:QTY', async () => {
    await srv.api('PUT', '/api/settings', { simFail: 'errqty' });
    await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] });
    expect(await app.wait('dispense.end')).toMatchObject({ phase: 'error', err: 'ERR:QTY', errText: expect.stringMatching(/refusé/) });
  });
});

describe('distribution d’une prise de l’agenda', () => {
  it('la prise due devient "prise" (taken)', async () => {
    const key = `${await seriesId('12:00')}@2026-03-02`;
    expect((await srv.api('GET', `/api/occurrences/${key}`)).body.status).toBe('due');
    const res = await srv.api('POST', '/api/dispense', { key });
    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({ key, qty: [1, 0, 0] }); // quantités de l'agenda
    await app.wait('dispense.end');
    expect((await srv.api('GET', `/api/occurrences/${key}`)).body).toMatchObject({ status: 'taken', record: { type: 'dose' } });
    expect((await srv.api('GET', '/api/history')).body[0]).toMatchObject({ type: 'dose', key, sched: new Date(2026, 2, 2, 12, 0).getTime() });
    // On ne peut pas la redistribuer
    expect((await srv.api('POST', '/api/dispense', { key })).status).toBe(409);
  });

  it('prendre en avance une prise à venir', async () => {
    const key = `${await seriesId('20:00')}@2026-03-02`;
    expect((await srv.api('POST', '/api/dispense', { key })).status).toBe(202);
    await app.wait('dispense.end');
    expect((await srv.api('GET', `/api/occurrences/${key}`)).body.status).toBe('taken');
  });

  it('prise sautée ou passée : refusée ; prise inconnue : 404', async () => {
    const key = `${await seriesId('12:00')}@2026-03-02`;
    await srv.api('POST', `/api/occurrences/${key}/skip`);
    expect((await srv.api('POST', '/api/dispense', { key })).status).toBe(409);
    const past = `${await seriesId('08:00')}@2026-03-02`;
    expect((await srv.api('POST', '/api/dispense', { key: past })).body.error).toMatch(/statut : past/);
    expect((await srv.api('POST', '/api/dispense', { key: 'inconnue@2026-03-02' })).status).toBe(404);
  });
});

describe('/ws/app', () => {
  it('à la connexion : état de l’appareil, journal récent et rappel en attente', async () => {
    const c = await appClient(srv);
    const dev = await c.wait('device.state');
    expect(dev).toMatchObject({ mode: 'sim', connected: true });
    const backlog = await c.wait('serial', (p) => p.backlog);
    expect(backlog.lines.map((l) => l.txt)).toContain('READY');
    expect(await c.wait('reminder')).toMatchObject({ time: '12:00', status: 'due' });
    c.close();
  });

  it('les modifications faites ailleurs arrivent en temps réel (data.changed)', async () => {
    await srv.api('PUT', '/api/reservoirs/1', { stock: 3 });
    expect(await app.wait('data.changed', (p) => p.what.includes('reservoirs'))).toEqual({ what: ['reservoirs'] });
  });

  it('un chemin WebSocket inconnu est refusé', async () => {
    const { connect } = await import('./helpers.js');
    await expect(connect(srv.ws('/ws/autre'))).rejects.toThrow(/404/);
  });

  it('en mode sim, /ws/device n’existe pas', async () => {
    const { connect } = await import('./helpers.js');
    await expect(connect(srv.ws('/ws/device?token=secret'))).rejects.toThrow(/404/);
  });
});

it('la distribution suivante peut démarrer après la fin', async () => {
  await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] });
  await app.wait('dispense.end');
  await waitFor(async () => (await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] })).status === 202);
});
