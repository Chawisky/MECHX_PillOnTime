// PUT /api/settings   mise à jour partielle : { window, sound, simFail, serial }

import { Router } from 'express';
import * as v from '../validate.js';

export function settingsRoutes({ store, events, lock }) {
  const r = Router();

  r.put('/settings', (req, res) =>
    lock(async () => {
      const saved = await store.saveSettings(v.settingsPatch(req.body, await store.getSettings()));
      events.publish('data.changed', { what: ['settings'] });
      res.json(saved);
    }),
  );

  return r;
}
