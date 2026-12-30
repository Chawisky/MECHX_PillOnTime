// Occurrences "enrichies" : la logique pure de shared/ + les données du store.
// Utilisé par les routes, le planificateur (rappels, prises manquées), la distribution et device-sync.

import { expandOccurrences, findOccurrence, buildHistoryIndex, occurrenceStatus } from '@distributeur/shared';

const KEYED_TYPES = ['dose', 'skipped', 'missed'];

/** Ajoute à une occurrence : statut, enregistrement d'historique lié, report éventuel. */
function decorate(o, record, now, windowMin, snoozeUntil) {
  return {
    ...o,
    status: occurrenceStatus(o, record, now, windowMin),
    record: record ? { id: record.id, type: record.type, t: record.t } : null,
    snoozedUntil: snoozeUntil > now ? snoozeUntil : null,
  };
}

async function context(store, keys) {
  const [settings, snooze, records] = await Promise.all([
    store.getSettings(),
    store.getSnoozes(),
    store.getHistory({ types: KEYED_TYPES, keys }),
  ]);
  // getHistory renvoie du plus récent au plus ancien ; l'index veut l'ordre chronologique.
  return { settings, snooze, index: buildHistoryIndex(records.reverse()) };
}

/** Occurrences sur [from, to[ ('AAAA-MM-JJ'), avec leur statut. */
export async function listOccurrences(store, from, to, now) {
  const [series, reservoirs] = await Promise.all([store.getSeries(), store.getReservoirs()]);
  const occ = expandOccurrences(series, reservoirs, from, to);
  const { settings, snooze, index } = await context(store, occ.map((o) => o.key));
  return occ.map((o) => decorate(o, index.get(o.key), now, settings.window, snooze[o.key]));
}

/** Une occurrence par sa clé, avec son statut (ou null). */
export async function getOccurrence(store, key, now) {
  const [series, reservoirs] = await Promise.all([store.getSeries(), store.getReservoirs()]);
  const o = findOccurrence(series, reservoirs, key);
  if (!o) return null;
  const { settings, snooze, index } = await context(store, [key]);
  return decorate(o, index.get(key), now, settings.window, snooze[key]);
}
