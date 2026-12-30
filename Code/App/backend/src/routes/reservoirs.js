// PUT /api/reservoirs/:index   (index 0, 1 ou 2 = A, B, C)
// Mise à jour partielle : on n'envoie que les champs à changer (ex. { stock: 30 }).

import { Router } from 'express';
import * as v from '../validate.js';

export function reservoirRoutes({ store, events, lock }) {
  const r = Router();

  r.put('/reservoirs/:index', (req, res) =>
    lock(async () => {
      const i = ['0', '1', '2'].indexOf(req.params.index);
      if (i < 0) throw v.notFound('Réservoir inconnu (index 0, 1 ou 2)');
      const reservoirs = await store.getReservoirs();
      const saved = await store.saveReservoir(i, v.reservoirPatch(req.body, reservoirs[i]));
      events.publish('data.changed', { what: ['reservoirs'] });
      res.json(saved);
    }),
  );

  return r;
}
