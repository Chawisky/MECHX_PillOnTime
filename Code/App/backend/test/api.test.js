import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createJsonStore } from '../src/store/json-store.js';
import { createApp } from '../src/app.js';
import { createEvents } from '../src/events.js';

// Horloge figée : lundi 2 mars 2026, 10:00 (heure de Paris)
const T0 = new Date(2026, 2, 2, 10, 0).getTime();
const MIN = 60000;

let dir, file, clock, store, app, published;
const now = () => clock;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'distributeur-test-'));
  file = path.join(dir, 'db.json');
  clock = T0;
  store = await createJsonStore(file, { now });
  const events = createEvents();
  published = [];
  events.subscribe((e) => published.push(e));
  app = createApp({ store, events, now });
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); // Windows : fichier parfois encore ouvert
});

const api = () => request(app);
const occ = (from, to) => api().get(`/api/occurrences?from=${from}&to=${to}`);
const newSeries = (data) => api().post('/api/series').send(data);
const DATA = { date: '2026-03-03', time: '09:00', qty: [1, 0, 0], rep: { type: 'daily' }, note: '' };

describe('données et état initial', () => {
  it('crée db.json avec les données d’exemple', async () => {
    const res = await api().get('/api/state');
    expect(res.status).toBe(200);
    expect(res.body.reservoirs.map((r) => r.name)).toEqual(['Doliprane', 'Vitamine D', 'Magnésium']);
    expect(res.body.series.map((s) => s.time)).toEqual(['08:00', '12:00', '20:00']);
    expect(res.body.settings).toEqual({ window: 60, sound: true, simFail: 'none', serial: true });
    expect(res.body.device).toEqual({ mode: 'sim', connected: true, since: null });
    expect(res.body.dispense).toBe(null);
    expect(res.body.serverTime).toBe(T0);
    const onDisk = JSON.parse(await fs.readFile(file, 'utf8'));
    expect(onDisk.series).toHaveLength(3);
  });

  it('les données survivent à un redémarrage', async () => {
    await api().put('/api/reservoirs/0').send({ stock: 5 }).expect(200);
    await newSeries(DATA).expect(201);
    const store2 = await createJsonStore(file, { now });
    expect((await store2.getReservoirs())[0].stock).toBe(5);
    expect(await store2.getSeries()).toHaveLength(4);
  });

  it('ne laisse pas de fichier temporaire', async () => {
    await api().put('/api/settings').send({ window: 30 }).expect(200);
    expect(await fs.readdir(dir)).toEqual(['db.json']);
  });

  it('refuse de démarrer si db.json est illisible (sans l’écraser)', async () => {
    await fs.writeFile(file, '{ pas du json', 'utf8');
    await expect(createJsonStore(file)).rejects.toThrow(/Impossible de lire/);
    expect(await fs.readFile(file, 'utf8')).toBe('{ pas du json');
  });

  it('POST /api/reset revient aux données d’exemple', async () => {
    await api().delete('/api/occurrences/' + (await store.getSeries())[0].id + '@2026-03-02?scope=all').expect(200);
    await api().post('/api/reset').expect(200);
    expect((await api().get('/api/state')).body.series).toHaveLength(3);
  });
});

describe('GET /api/occurrences', () => {
  it('déplie les séries avec leur statut', async () => {
    const res = await occ('2026-03-02', '2026-03-04');
    expect(res.status).toBe(200);
    expect(res.body.map((o) => `${o.date} ${o.time} ${o.status}`)).toEqual([
      '2026-03-02 08:00 past', // série créée à 10:00 : pas comptée comme oubli
      '2026-03-02 12:00 upcoming',
      '2026-03-02 20:00 upcoming',
      '2026-03-03 08:00 upcoming',
      '2026-03-03 12:00 upcoming',
      '2026-03-03 20:00 upcoming',
    ]);
    expect(res.body[0]).toMatchObject({ qty: [2, 1, 0], rec: true, record: null, snoozedUntil: null });
  });

  it('statuts due puis missed selon la fenêtre', async () => {
    clock = new Date(2026, 2, 3, 12, 30).getTime(); // le lendemain, 12:30
    const res = await occ('2026-03-03', '2026-03-04');
    expect(res.body.map((o) => o.status)).toEqual(['missed', 'due', 'upcoming']);
  });

  it('GET /api/occurrences/:key', async () => {
    const [s] = await store.getSeries();
    const res = await api().get(`/api/occurrences/${s.id}@2026-03-05`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ date: '2026-03-05', time: '08:00', status: 'upcoming' });
    await api().get(`/api/occurrences/${s.id}@2026-02-01`).expect(404);
  });

  it('valide les paramètres', async () => {
    for (const q of ['', '?from=2026-03-02', '?from=2026-3-2&to=2026-03-05', '?from=2026-03-05&to=2026-03-05', '?from=2026-01-01&to=2028-01-01']) {
      const res = await api().get('/api/occurrences' + q);
      expect(res.status, q).toBe(400);
      expect(res.body.error, q).toBeTypeOf('string');
    }
  });
});

describe('POST /api/series', () => {
  it('crée une prise et prévient les navigateurs', async () => {
    const res = await newSeries({ ...DATA, note: '  repas  ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ start: '2026-03-03', time: '09:00', qty: [1, 0, 0], note: 'repas', created: T0, ex: {} });
    expect(res.body.rep).toMatchObject({ type: 'daily', end: 'never' });
    expect(published).toEqual([{ type: 'data.changed', payload: { what: ['series'] } }]);
    const day = await occ('2026-03-03', '2026-03-04');
    expect(day.body.map((o) => o.time)).toEqual(['08:00', '09:00', '12:00', '20:00']);
  });

  it('répétitions : certains jours, tous les X jours, fin après N prises', async () => {
    await newSeries({ ...DATA, date: '2026-03-02', time: '07:00', rep: { type: 'weekly', days: [4, 0, 0] } }).expect(201);
    await newSeries({ ...DATA, date: '2026-03-02', time: '06:00', rep: { type: 'interval', n: 3, end: 'count', count: 2 } }).expect(201);
    const res = await occ('2026-03-01', '2026-03-15');
    const at = (t) => res.body.filter((o) => o.time === t).map((o) => o.date);
    expect(at('07:00')).toEqual(['2026-03-02', '2026-03-06', '2026-03-09', '2026-03-13']);
    expect(at('06:00')).toEqual(['2026-03-02', '2026-03-05']);
  });

  it.each([
    ['quantité > 10', { qty: [11, 0, 0] }, /qty A/],
    ['quantité négative', { qty: [1, -1, 0] }, /qty B/],
    ['quantité non entière', { qty: [1.5, 0, 0] }, /qty A/],
    ['aucune pilule', { qty: [0, 0, 0] }, /au moins une pilule/],
    ['date invalide', { date: '2026-02-30' }, /AAAA-MM-JJ/],
    ['heure invalide', { time: '25:00' }, /HH:MM/],
    ['jours manquants', { rep: { type: 'weekly', days: [] } }, /au moins un jour/],
    ['jour invalide', { rep: { type: 'weekly', days: [7] } }, /rep.days/],
    ['intervalle invalide', { rep: { type: 'interval', n: 1 } }, /rep.n/],
    ['fin avant le début', { rep: { type: 'daily', end: 'date', until: '2026-03-01' } }, /après le début/],
    ['type inconnu', { rep: { type: 'monthly' } }, /rep.type/],
    ['champ inconnu', { qte: [1, 0, 0] }, /champ inconnu/],
    ['note trop longue', { note: 'x'.repeat(81) }, /80 caractères/],
  ])('refuse : %s', async (_, patch, msg) => {
    const res = await newSeries({ ...DATA, ...patch });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(msg);
    expect(published).toEqual([]);
  });

  it('un réservoir inactif ne compte pas', async () => {
    await api().put('/api/reservoirs/0').send({ active: false }).expect(200);
    const res = await newSeries({ ...DATA, qty: [3, 0, 0] });
    expect(res.status).toBe(400);
    // …et ses pilules disparaissent des prises existantes : la prise de 12:00 (1 A) n'existe plus
    const day = await occ('2026-03-03', '2026-03-04');
    expect(day.body.map((o) => [o.time, o.qty])).toEqual([
      ['08:00', [0, 1, 0]],
      ['20:00', [0, 2, 0]],
    ]);
  });

  it('corps JSON invalide', async () => {
    const res = await api().post('/api/series').set('Content-Type', 'application/json').send('{ oups');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/JSON invalide/);
  });
});

describe('modifier / supprimer une prise répétée', () => {
  let key, sid;
  beforeEach(async () => {
    sid = (await store.getSeries())[0].id; // 08:00 tous les jours
    key = (date) => `${sid}@${date}`;
  });
  const edit = (date, time = '08:30', qty = [1, 1, 0]) => ({ date, time, qty, rep: { type: 'daily' }, note: '' });

  it('portée "one" : seule cette prise change', async () => {
    await api().patch(`/api/occurrences/${key('2026-03-04')}`).send({ scope: 'one', data: edit('2026-03-04') }).expect(200);
    const res = await occ('2026-03-03', '2026-03-06');
    const morning = res.body.filter((o) => o.sid === sid).map((o) => `${o.date} ${o.time}`);
    expect(morning).toEqual(['2026-03-03 08:00', '2026-03-04 08:30', '2026-03-05 08:00']);
  });

  it('portée "following" : cette prise et les suivantes', async () => {
    await api().patch(`/api/occurrences/${key('2026-03-04')}`).send({ scope: 'following', data: edit('2026-03-04') }).expect(200);
    const res = await occ('2026-03-03', '2026-03-06');
    const morning = res.body.filter((o) => o.time.startsWith('08')).map((o) => `${o.date} ${o.time}`);
    expect(morning).toEqual(['2026-03-03 08:00', '2026-03-04 08:30', '2026-03-05 08:30']);
    expect(await store.getSeries()).toHaveLength(4);
  });

  it('portée "all" : toute la série', async () => {
    await api().patch(`/api/occurrences/${key('2026-03-04')}`).send({ scope: 'all', data: edit('2026-03-04', '07:45') }).expect(200);
    const res = await occ('2026-03-02', '2026-03-04');
    expect(res.body.filter((o) => o.sid === sid).map((o) => o.time)).toEqual(['07:45', '07:45']);
  });

  it('la portée est obligatoire pour une prise répétée', async () => {
    const res = await api().patch(`/api/occurrences/${key('2026-03-04')}`).send({ data: edit('2026-03-04') });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/scope/);
  });

  it('prise introuvable : 404', async () => {
    await api().patch(`/api/occurrences/inconnu@2026-03-04`).send({ scope: 'one', data: edit('2026-03-04') }).expect(404);
    await api().delete(`/api/occurrences/${key('2026-02-01')}?scope=one`).expect(404);
  });

  it('suppression : one, following, all', async () => {
    const morning = async () => (await occ('2026-03-02', '2026-03-08')).body.filter((o) => o.sid === sid).map((o) => o.date.slice(8));
    await api().delete(`/api/occurrences/${key('2026-03-03')}?scope=one`).expect(200);
    expect(await morning()).toEqual(['02', '04', '05', '06', '07']);
    await api().delete(`/api/occurrences/${key('2026-03-06')}?scope=following`).expect(200);
    expect(await morning()).toEqual(['02', '04', '05']);
    await api().delete(`/api/occurrences/${key('2026-03-04')}?scope=all`).expect(200);
    expect(await morning()).toEqual([]);
    await api().delete(`/api/occurrences/${key('2026-03-04')}?scope=one`).expect(404);
  });

  it('prise unique : la portée n’est pas nécessaire', async () => {
    const s = (await newSeries({ ...DATA, rep: { type: 'none' } })).body;
    await api().delete(`/api/occurrences/${s.id}@2026-03-03`).expect(200);
    expect((await store.getSeries()).find((x) => x.id === s.id)).toBeUndefined();
  });
});

describe('sauter / reporter', () => {
  let key;
  beforeEach(async () => {
    key = (await store.getSeries())[1].id + '@2026-03-02'; // 12:00 aujourd'hui
    clock = new Date(2026, 2, 2, 12, 10).getTime(); // la prise est "due"
  });

  it('sauter une prise l’enregistre dans l’historique', async () => {
    const res = await api().post(`/api/occurrences/${key}/skip`);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ type: 'skipped', key, t: clock, sched: new Date(2026, 2, 2, 12, 0).getTime(), qty: [1, 0, 0] });
    const o = await api().get(`/api/occurrences/${key}`);
    expect(o.body).toMatchObject({ status: 'skipped', record: { type: 'skipped', t: clock } });
    // Deuxième fois : déjà enregistrée
    await api().post(`/api/occurrences/${key}/skip`).expect(409);
  });

  it('reporter le rappel de 10 minutes (ou autre durée)', async () => {
    const res = await api().post(`/api/occurrences/${key}/snooze`);
    expect(res.body).toEqual({ key, until: clock + 10 * MIN });
    expect((await api().get('/api/state')).body.snooze).toEqual({ [key]: clock + 10 * MIN });
    expect((await api().get(`/api/occurrences/${key}`)).body.snoozedUntil).toBe(clock + 10 * MIN);

    await api().post(`/api/occurrences/${key}/snooze`).send({ minutes: 5 }).expect(200);
    expect((await api().get('/api/state')).body.snooze[key]).toBe(clock + 5 * MIN);
    await api().post(`/api/occurrences/${key}/snooze`).send({ minutes: 0 }).expect(400);

    // Une fois le report passé, il disparaît
    clock += 6 * MIN;
    expect((await api().get('/api/state')).body.snooze).toEqual({});
  });
});

describe('réservoirs et réglages', () => {
  it('PUT /api/reservoirs/:index met à jour partiellement', async () => {
    const res = await api().put('/api/reservoirs/2').send({ name: ' Fer ', stock: 12, motor: true, color: '#4f86c6' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ name: 'Fer', color: '#4f86c6', active: true, stock: 12, capacity: 30, threshold: 6, motor: true });
    expect(published).toEqual([{ type: 'data.changed', payload: { what: ['reservoirs'] } }]);
  });

  it.each([
    ['/api/reservoirs/3', { stock: 1 }, 404],
    ['/api/reservoirs/A', { stock: 1 }, 404],
    ['/api/reservoirs/0', { name: '  ' }, 400],
    ['/api/reservoirs/0', { stock: 1000 }, 400],
    ['/api/reservoirs/0', { capacity: 0 }, 400],
    ['/api/reservoirs/0', { color: 'rouge' }, 400],
    ['/api/reservoirs/0', { active: 'oui' }, 400],
    ['/api/reservoirs/0', { volume: 3 }, 400],
  ])('refuse %s %j', async (url, body, status) => {
    const res = await api().put(url).send(body);
    expect(res.status).toBe(status);
    expect(res.body.error).toBeTypeOf('string');
  });

  it('PUT /api/settings', async () => {
    const res = await api().put('/api/settings').send({ window: 30, simFail: 'stall' });
    expect(res.body).toEqual({ window: 30, sound: true, simFail: 'stall', serial: true });
    await api().put('/api/settings').send({ window: 45 }).expect(400);
    await api().put('/api/settings').send({ simFail: 'boom' }).expect(400);
    await api().put('/api/settings').send({ link: 'ws' }).expect(400);
  });

  it('la fenêtre de prise change les statuts', async () => {
    clock = new Date(2026, 2, 2, 12, 45).getTime();
    const status12 = async () => (await occ('2026-03-02', '2026-03-03')).body.find((o) => o.time === '12:00').status;
    expect(await status12()).toBe('due');
    await api().put('/api/settings').send({ window: 30 }).expect(200);
    expect(await status12()).toBe('missed');
  });
});

describe('historique', () => {
  beforeEach(async () => {
    await store.addHistory({ id: 'h1', t: 1, type: 'manual', qty: [1, 0, 0] });
    await store.addHistory({ id: 'h2', t: 2, type: 'dose', key: 'x@2026-03-01', qty: [1, 0, 0] });
    await store.addHistory({ id: 'h3', t: 3, type: 'error', qty: [1, 0, 0], note: 'Timeout' });
    await store.addHistory({ id: 'h4', t: 4, type: 'skipped', key: 'x@2026-03-02', qty: [1, 0, 0] });
  });

  it('du plus récent au plus ancien, filtre et limite', async () => {
    expect((await api().get('/api/history')).body.map((h) => h.id)).toEqual(['h4', 'h3', 'h2', 'h1']);
    expect((await api().get('/api/history?type=dose,manual')).body.map((h) => h.id)).toEqual(['h2', 'h1']);
    expect((await api().get('/api/history?limit=2')).body.map((h) => h.id)).toEqual(['h4', 'h3']);
    await api().get('/api/history?type=autre').expect(400);
    await api().get('/api/history?limit=0').expect(400);
  });

  it('DELETE /api/history efface tout', async () => {
    await api().delete('/api/history').expect(200);
    expect((await api().get('/api/history')).body).toEqual([]);
  });
});

it('route inconnue : 404 en JSON', async () => {
  const res = await api().get('/api/nimporte');
  expect(res.status).toBe(404);
  expect(res.body.error).toMatch(/Route inconnue/);
});
