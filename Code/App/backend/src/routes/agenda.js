// Agenda : séries et occurrences (prises prévues).
//
// GET    /api/occurrences?from=AAAA-MM-JJ&to=AAAA-MM-JJ   occurrences de [from, to[ avec statut
// GET    /api/occurrences/:key                            une occurrence
// POST   /api/series                       { date, time, qty, rep, note }   nouvelle prise
// PATCH  /api/occurrences/:key             { scope, data }                  modifier
// DELETE /api/occurrences/:key?scope=…                                      supprimer
// POST   /api/occurrences/:key/skip                                         sauter la prise
// POST   /api/occurrences/:key/snooze      { minutes = 10 }                  reporter le rappel

import { Router } from 'express';
import { applyEdit, applyDelete, findOccurrence, dayDiff, pd, uid } from '@distributeur/shared';
import { listOccurrences, getOccurrence } from '../agenda.js';
import * as v from '../validate.js';

const MAX_RANGE_DAYS = 400; // une vue « mois » ou « année » suffit largement

export function agendaRoutes({ store, events, lock, now }) {
  const r = Router();
  const changed = (...what) => events.publish('data.changed', { what });

  /** Charge séries + réservoirs et l'occurrence visée (404 si elle n'existe pas). */
  async function loadOcc(key) {
    const [series, reservoirs] = await Promise.all([store.getSeries(), store.getReservoirs()]);
    const occ = findOccurrence(series, reservoirs, key);
    if (!occ) throw v.notFound(`Prise introuvable : ${key}`);
    return { series, reservoirs, occ };
  }

  r.get('/occurrences', async (req, res) => {
    const from = v.dateStr(req.query.from, 'from');
    const to = v.dateStr(req.query.to, 'to');
    const span = dayDiff(pd(from), pd(to));
    if (span <= 0) throw v.badRequest('to doit être après from');
    if (span > MAX_RANGE_DAYS) throw v.badRequest(`Intervalle trop long (${MAX_RANGE_DAYS} jours maximum)`);
    res.json(await listOccurrences(store, from, to, now()));
  });

  r.get('/occurrences/:key', async (req, res) => {
    const occ = await getOccurrence(store, req.params.key, now());
    if (!occ) throw v.notFound(`Prise introuvable : ${req.params.key}`);
    res.json(occ);
  });

  r.post('/series', (req, res) =>
    lock(async () => {
      const [series, reservoirs] = await Promise.all([store.getSeries(), store.getReservoirs()]);
      const data = v.seriesData(req.body, reservoirs);
      const next = applyEdit(series, null, data, 'all', { now: now() });
      await store.saveSeries(next);
      changed('series');
      res.status(201).json(next[next.length - 1]);
    }),
  );

  r.patch('/occurrences/:key', (req, res) =>
    lock(async () => {
      const { series, reservoirs, occ } = await loadOcc(req.params.key);
      const body = v.object(req.body);
      const scope = v.scope(body.scope, occ.rec);
      const data = v.seriesData(body.data, reservoirs);
      await store.saveSeries(applyEdit(series, occ, data, scope, { now: now() }));
      changed('series');
      res.json({ ok: true });
    }),
  );

  r.delete('/occurrences/:key', (req, res) =>
    lock(async () => {
      const { series, occ } = await loadOcc(req.params.key);
      const scope = v.scope(req.query.scope, occ.rec);
      await store.saveSeries(applyDelete(series, occ, scope));
      changed('series');
      res.json({ ok: true });
    }),
  );

  r.post('/occurrences/:key/skip', (req, res) =>
    lock(async () => {
      const occ = await getOccurrence(store, req.params.key, now());
      if (!occ) throw v.notFound(`Prise introuvable : ${req.params.key}`);
      if (occ.record) throw v.conflict('Cette prise est déjà enregistrée dans l’historique');
      const entry = await store.addHistory({ id: uid(), type: 'skipped', key: occ.key, t: now(), sched: occ.dt, qty: occ.qty });
      changed('history');
      res.status(201).json(entry);
    }),
  );

  r.post('/occurrences/:key/snooze', (req, res) =>
    lock(async () => {
      await loadOcc(req.params.key);
      const body = v.object(req.body);
      const minutes = v.intIn(body.minutes ?? 10, 1, 120, 'minutes');
      const until = now() + minutes * 60000;
      await store.setSnooze(req.params.key, until);
      changed('snooze');
      res.json({ key: req.params.key, until });
    }),
  );

  return r;
}
