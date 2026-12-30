// Données d'exemple, reprises de defaultState() du prototype.
// Utilisées quand db.json n'existe pas encore, et pour « Tout réinitialiser ».

import { ds, makeRep, uid } from '@distributeur/shared';

export const COLORS = ['#2f9e8f', '#e0a43a', '#8a74c9', '#4f86c6', '#d9706b', '#6aa84f'];

export const DEFAULT_SETTINGS = { window: 60, sound: true, simFail: 'none', serial: true };

/** @param {number} now  instant de création (ms), injectable pour les tests */
export function defaultState(now = Date.now()) {
  const today = ds(new Date(now));
  const serie = (time, qty, note = '') => ({ id: uid(), start: today, time, qty, rep: makeRep('daily'), note, ex: {}, created: now });
  return {
    reservoirs: [
      { name: 'Doliprane', color: COLORS[0], active: true, stock: 24, capacity: 30, threshold: 6, motor: true },
      { name: 'Vitamine D', color: COLORS[1], active: true, stock: 14, capacity: 30, threshold: 6, motor: true },
      { name: 'Magnésium', color: COLORS[2], active: true, stock: 30, capacity: 30, threshold: 6, motor: false },
    ],
    // Planning repris du menu LCD : 8:00 -> 2 A + 1 B, 12:00 -> 1 A, 20:00 -> 2 B
    series: [serie('08:00', [2, 1, 0], 'Au petit-déjeuner'), serie('12:00', [1, 0, 0]), serie('20:00', [0, 2, 0])],
    history: [],
    snooze: {},
    settings: { ...DEFAULT_SETTINGS },
  };
}
