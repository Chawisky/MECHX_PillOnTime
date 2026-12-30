// Planificateur : toutes les 30 s,
//   1. enregistre les prises manquées des 7 derniers jours (port de logMissed())
//   2. envoie un rappel ('reminder') pour la première prise "due" qui n'est pas reportée
//      (port de checkReminder()). Rien pendant une distribution.
//
// Le serveur ne distribue JAMAIS tout seul : le rappel propose, l'utilisateur décide.

import { ds, startDay, addDays, uid } from '@distributeur/shared';
import { listOccurrences } from './agenda.js';

export function createScheduler({ store, events, lock, dispenser, now = Date.now, intervalMs = 30000 }) {
  let timer = null;

  /** Jours [aujourd'hui + a, aujourd'hui + b[ au format texte. */
  const range = (a, b) => {
    const t0 = startDay(new Date(now()));
    return [ds(addDays(t0, a)), ds(addDays(t0, b))];
  };

  /** Ajoute un enregistrement 'missed' pour chaque prise manquée non encore notée. */
  function logMissed() {
    return lock(async () => {
      const [from, to] = range(-7, 1);
      const [occ, settings] = await Promise.all([listOccurrences(store, from, to, now()), store.getSettings()]);
      let n = 0;
      for (const o of occ) {
        if (o.record || o.status !== 'missed') continue;
        await store.addHistory({ id: uid(), type: 'missed', key: o.key, t: o.dt + settings.window * 60000, sched: o.dt, qty: o.qty });
        n++;
      }
      if (n) events.publish('data.changed', { what: ['history'] });
      return n;
    });
  }

  /** Prise à rappeler maintenant (ou null). */
  async function pendingReminder() {
    if (dispenser?.current()) return null;
    const [from, to] = range(-1, 1);
    const occ = await listOccurrences(store, from, to, now());
    return occ.find((o) => o.status === 'due' && !o.snoozedUntil) || null;
  }

  async function tick() {
    try {
      await logMissed();
      const o = await pendingReminder();
      if (o) events.publish('reminder', o);
    } catch (e) {
      console.error('Planificateur : ', e);
    }
  }

  return {
    tick,
    logMissed,
    pendingReminder,
    start() {
      clearInterval(timer);
      timer = setInterval(tick, intervalMs);
      return tick();
    },
    stop() {
      clearInterval(timer);
    },
  };
}
