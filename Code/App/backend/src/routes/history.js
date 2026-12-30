// GET    /api/history?type=dose,manual&limit=200   du plus récent au plus ancien
// DELETE /api/history                              « Effacer l'historique »

import { Router } from 'express';
import * as v from '../validate.js';

export function historyRoutes({ store, events, lock }) {
  const r = Router();

  r.get('/history', async (req, res) => {
    let types;
    if (req.query.type) {
      types = String(req.query.type).split(',');
      for (const t of types) if (!v.HISTORY_TYPES.includes(t)) throw v.badRequest(`type : valeurs possibles ${v.HISTORY_TYPES.join(', ')}`);
    }
    const limit = req.query.limit === undefined ? 200 : v.intIn(Number(req.query.limit), 1, 2000, 'limit');
    res.json(await store.getHistory({ types, limit }));
  });

  r.delete('/history', (req, res) =>
    lock(async () => {
      await store.clearHistory();
      events.publish('data.changed', { what: ['history'] });
      res.json({ ok: true });
    }),
  );

  return r;
}
