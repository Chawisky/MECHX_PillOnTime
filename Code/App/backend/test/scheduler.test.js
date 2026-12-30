// Planificateur : prises manquées et rappels, avec une horloge figée.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeRep } from '@distributeur/shared';
import { createJsonStore } from '../src/store/json-store.js';
import { createScheduler } from '../src/scheduler.js';
import { createEvents } from '../src/events.js';
import { createLock } from '../src/lock.js';

const H = 3600e3;
const at = (d, h, m = 0) => new Date(2026, 2, d, h, m).getTime(); // mars 2026

let dir, store, clock, published, busy, sched;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'distributeur-sched-'));
  clock = at(2, 10); // lundi 2 mars, 10:00
  store = await createJsonStore(path.join(dir, 'db.json'), { now: () => clock });
  // Une prise à 08:00 tous les jours depuis le 27 février, créée bien avant
  await store.saveSeries([
    { id: 's8', start: '2026-02-27', time: '08:00', qty: [1, 0, 0], rep: makeRep('daily'), note: '', ex: {}, created: at(1, 0) - 10 * 24 * H },
  ]);
  const events = createEvents();
  published = [];
  events.subscribe((e) => published.push(e));
  busy = null;
  sched = createScheduler({ store, events, lock: createLock(), dispenser: { current: () => busy }, now: () => clock });
});
afterEach(async () => {
  sched.stop();
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); // Windows : fichier parfois encore ouvert
});

describe('prises manquées', () => {
  it('enregistre chaque prise manquée une seule fois', async () => {
    expect(await sched.logMissed()).toBe(4); // 27, 28 février, 1er et 2 mars
    const missed = await store.getHistory({ types: ['missed'] });
    expect(missed.map((h) => h.key).sort()).toEqual(['s8@2026-02-27', 's8@2026-02-28', 's8@2026-03-01', 's8@2026-03-02']);
    expect(missed.find((h) => h.key === 's8@2026-03-02')).toMatchObject({ sched: at(2, 8), t: at(2, 9), qty: [1, 0, 0] });
    expect(published).toEqual([{ type: 'data.changed', payload: { what: ['history'] } }]);
    expect(await sched.logMissed()).toBe(0);
  });

  it('ne regarde que les 7 derniers jours', async () => {
    clock = at(20, 10);
    await sched.logMissed();
    const keys = (await store.getHistory({ types: ['missed'] })).map((h) => h.key);
    expect(keys).toHaveLength(8); // du 13 au 20 mars
    expect(keys).not.toContain('s8@2026-03-12');
  });

  it('une prise prise ou sautée n’est pas "manquée"', async () => {
    await store.addHistory({ id: 'a', type: 'dose', key: 's8@2026-03-02', t: at(2, 8), qty: [1, 0, 0] });
    await store.addHistory({ id: 'b', type: 'skipped', key: 's8@2026-03-01', t: at(1, 8), qty: [1, 0, 0] });
    expect(await sched.logMissed()).toBe(2);
  });
});

describe('rappels', () => {
  beforeEach(() => {
    clock = at(2, 8, 10); // la prise de 08:00 est "due"
  });

  it('envoie un rappel pour la prise due', async () => {
    await sched.tick();
    const reminders = published.filter((e) => e.type === 'reminder');
    expect(reminders).toHaveLength(1);
    expect(reminders[0].payload).toMatchObject({ key: 's8@2026-03-02', status: 'due', time: '08:00' });
  });

  it('pas de rappel si la prise est reportée, ou pendant une distribution', async () => {
    await store.setSnooze('s8@2026-03-02', clock + 5 * 60000);
    expect(await sched.pendingReminder()).toBe(null);
    clock += 6 * 60000; // le report est fini
    expect(await sched.pendingReminder()).toMatchObject({ key: 's8@2026-03-02' });
    busy = { phase: 'run' };
    expect(await sched.pendingReminder()).toBe(null);
  });

  it('plus de rappel une fois la prise sautée', async () => {
    await store.addHistory({ id: 'x', type: 'skipped', key: 's8@2026-03-02', t: clock, qty: [1, 0, 0] });
    expect(await sched.pendingReminder()).toBe(null);
  });
});
