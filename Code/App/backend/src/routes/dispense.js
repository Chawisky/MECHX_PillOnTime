// POST /api/dispense   { qty: [a, b, c] }  distribution manuelle
//                      { key }             prise de l'agenda (quantités de l'agenda)
// Réponse 202 immédiate ; la progression arrive par /ws/app (dispense.update, dispense.end).
// 409 si une distribution est déjà en cours, 503 si l'ESP32 n'est pas connecté.

import { Router } from 'express';
import * as v from '../validate.js';

export function dispenseRoutes({ dispenser }) {
  const r = Router();

  r.post('/dispense', async (req, res) => {
    const body = v.object(req.body);
    let started;
    if (body.key !== undefined) {
      if (typeof body.key !== 'string' || !body.key) throw v.badRequest('key : clé de prise attendue');
      started = await dispenser.start({ key: body.key });
    } else {
      started = await dispenser.start({ qty: v.qty(body.qty) });
    }
    res.status(202).json(started);
  });

  return r;
}
