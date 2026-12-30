// GET  /api/state  : chargement initial de l'application
// POST /api/reset  : « Tout réinitialiser » (données d'exemple)

import { Router } from 'express';

export function stateRoutes({ store, events, lock, now, device, dispenser }) {
  const r = Router();

  r.get('/state', async (req, res) => {
    const [reservoirs, settings, series, snooze] = await Promise.all([
      store.getReservoirs(),
      store.getSettings(),
      store.getSeries(),
      store.getSnoozes(),
    ]);
    res.json({
      reservoirs,
      settings,
      series,
      snooze,
      device: device.state(),
      dispense: dispenser?.current() ?? null, // distribution en cours (ou null)
      serverTime: now(),
    });
  });

  r.post('/reset', (req, res) =>
    lock(async () => {
      await store.reset();
      events.publish('data.changed', { what: ['all'] });
      res.json({ ok: true });
    }),
  );

  return r;
}
