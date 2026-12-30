// Statut d'une occurrence (prise prévue), repris de status() dans le prototype.
//
//   taken    : distribuée (historique 'dose')
//   skipped  : sautée volontairement (historique 'skipped')
//   missed   : manquée (historique 'missed', ou fenêtre dépassée)
//   upcoming : pas encore l'heure
//   due      : c'est l'heure (jusqu'à heure + fenêtre)
//   past     : passée, mais la série a été créée après coup (pas comptée comme oubli)

/** Types d'historique qui « règlent » une occurrence. */
const KEYED_TYPES = ['dose', 'skipped', 'missed'];

/**
 * Historique -> Map(clé d'occurrence -> enregistrement). Le dernier enregistrement gagne,
 * sauf qu'une prise distribuée ('dose') l'emporte toujours : une distribution faite hors ligne
 * et transmise plus tard reste « prise » même si la prise avait été notée « manquée » entre-temps.
 */
export function buildHistoryIndex(history = []) {
  const index = new Map();
  for (const h of history) {
    if (!h.key || !KEYED_TYPES.includes(h.type)) continue;
    if (index.get(h.key)?.type !== 'dose') index.set(h.key, h);
  }
  return index;
}

/**
 * @param {object} occ        occurrence (voir expandOccurrences) : il faut `dt` et `created`
 * @param {object} [record]   enregistrement d'historique lié à cette occurrence, s'il existe
 * @param {number} now        instant présent (ms)
 * @param {number} windowMin  fenêtre de prise, en minutes
 */
export function occurrenceStatus(occ, record, now, windowMin) {
  if (record) return record.type === 'dose' ? 'taken' : record.type;
  if (now < occ.dt) return 'upcoming';
  if (now <= occ.dt + windowMin * 60000) return 'due';
  if (occ.dt < occ.created) return 'past';
  return 'missed';
}
