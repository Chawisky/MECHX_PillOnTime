// Stockage dans un fichier JSON (data/db.json).
//
// Les données sont gardées en mémoire et réécrites entièrement à chaque modification.
// Écriture "atomique" : on écrit d'abord un fichier temporaire, puis on le renomme.
// Si le PC s'éteint pendant l'écriture, db.json reste intact (ancienne version).
//
// Toutes les méthodes sont asynchrones et renvoient des COPIES des données :
// c'est l'interface que devra respecter un autre stockage (ex. supabase-store.js).

import fs from 'node:fs/promises';
import path from 'node:path';
import { clone } from '@distributeur/shared';
import { defaultState, DEFAULT_SETTINGS } from './default-state.js';

export const HISTORY_MAX = 2000; // comme le prototype : on garde les 2000 derniers enregistrements

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Écrit `data` dans `file` via un fichier temporaire puis un renommage. */
async function atomicWrite(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, data, 'utf8');
  // Sous Windows, le renommage peut échouer brièvement si un antivirus ou un éditeur
  // lit le fichier au même moment : on réessaie quelques fois.
  for (let i = 0; ; i++) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (e) {
      if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      await sleep(50 * (i + 1));
    }
  }
}

/** Complète un état lu sur disque avec les valeurs par défaut (comme load() du prototype). */
function normalize(raw, now) {
  const d = defaultState(now);
  const db = raw && typeof raw === 'object' ? raw : {};
  return {
    reservoirs: Array.isArray(db.reservoirs) && db.reservoirs.length === 3 ? db.reservoirs : d.reservoirs,
    series: Array.isArray(db.series) ? db.series : [],
    history: Array.isArray(db.history) ? db.history : [],
    snooze: db.snooze && typeof db.snooze === 'object' ? db.snooze : {},
    settings: { ...DEFAULT_SETTINGS, ...(db.settings || {}) },
  };
}

/**
 * Crée le store. Si le fichier n'existe pas, il est créé avec les données d'exemple.
 * @param {string} file  chemin de db.json
 * @param {object} [opts]
 * @param {() => number} [opts.now]  horloge (injectable pour les tests)
 */
export async function createJsonStore(file, { now = Date.now } = {}) {
  let db;
  try {
    db = normalize(JSON.parse(await fs.readFile(file, 'utf8')), now());
  } catch (e) {
    if (e.code !== 'ENOENT') {
      // Fichier illisible : on refuse de démarrer plutôt que d'écraser les données.
      throw new Error(`Impossible de lire ${file} : ${e.message}`);
    }
    db = defaultState(now());
  }

  // Les écritures sont enchaînées les unes après les autres (jamais deux en même temps).
  let queue = Promise.resolve();
  function persist() {
    const data = JSON.stringify(db, null, 2); // instantané pris maintenant
    const p = queue.then(() => atomicWrite(file, data));
    queue = p.catch(() => {}); // une erreur ne doit pas bloquer les écritures suivantes
    return p;
  }

  function pruneSnooze() {
    const t = now();
    for (const k in db.snooze) if (db.snooze[k] < t) delete db.snooze[k];
  }

  await persist(); // crée le fichier s'il n'existait pas (et le normalise sinon)

  return {
    kind: 'json',

    // ----- Réservoirs (toujours 3 : index 0..2 = A..C) -----
    async getReservoirs() {
      return clone(db.reservoirs);
    },
    async saveReservoir(index, reservoir) {
      db.reservoirs[index] = clone(reservoir);
      await persist();
      return clone(reservoir);
    },

    // ----- Réglages -----
    async getSettings() {
      return clone(db.settings);
    },
    async saveSettings(settings) {
      db.settings = clone(settings);
      await persist();
      return clone(settings);
    },

    // ----- Séries (agenda) : on enregistre la liste complète -----
    async getSeries() {
      return clone(db.series);
    },
    async saveSeries(series) {
      db.series = clone(series);
      await persist();
    },

    // ----- Historique -----
    /**
     * @param {object} [q]
     * @param {string[]} [q.types]  ne garder que ces types
     * @param {string[]} [q.keys]   ne garder que ces clés d'occurrence
     * @param {number}   [q.limit]  nombre max de résultats
     * @returns les enregistrements, du plus récent au plus ancien
     */
    async getHistory({ types, keys, limit } = {}) {
      const keySet = keys ? new Set(keys) : null;
      const out = [];
      for (let i = db.history.length - 1; i >= 0; i--) {
        const h = db.history[i];
        if (types && !types.includes(h.type)) continue;
        if (keySet && !keySet.has(h.key)) continue;
        out.push(h);
        if (limit && out.length >= limit) break;
      }
      return clone(out);
    },
    async addHistory(entry) {
      db.history.push(clone(entry));
      if (db.history.length > HISTORY_MAX) db.history = db.history.slice(-HISTORY_MAX);
      await persist();
      return clone(entry);
    },
    async clearHistory() {
      db.history = [];
      await persist();
    },

    // ----- Reports de rappel : { clé d'occurrence: timestamp de fin } -----
    async getSnoozes() {
      pruneSnooze();
      return clone(db.snooze);
    },
    async setSnooze(key, until) {
      pruneSnooze();
      db.snooze[key] = until;
      await persist();
    },

    // ----- Tout réinitialiser (données d'exemple) -----
    async reset() {
      db = defaultState(now());
      await persist();
    },
  };
}
