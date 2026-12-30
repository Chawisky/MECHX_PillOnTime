// Calendrier : dépliage des répétitions et modifications d'une série.
// Repris des sections 3 et 7 du prototype, sans variable globale.
//
// Une "série" = date de départ + heure + quantités + règle de répétition
// + exceptions (ex[date] = { deleted: true } ou { time, qty }).
//
// series = {
//   id, start: 'AAAA-MM-JJ', time: 'HH:MM', qty: [a, b, c], note, created: timestamp,
//   rep: { type: 'none'|'daily'|'interval'|'weekly', n, days: [0..6], end: 'never'|'date'|'count', until, count },
//   ex: { 'AAAA-MM-JJ': { deleted: true } | { time, qty } }
// }

import { ds, pd, toDate, startDay, addDays, dayDiff, wd, at } from './dates.js';
import { QTE_MAX } from './protocol.js';
import { clamp, uid, clone } from './util.js';

/** Règle de répétition avec ses valeurs par défaut (comme rep() dans le prototype). */
export const makeRep = (type, extra = {}) => ({ type, n: 2, days: [], end: 'never', until: '', count: 10, ...extra });

/**
 * Quantités réellement distribuables : entiers bornés à 0..QTE_MAX,
 * et 0 pour un réservoir inactif. Sans `reservoirs`, tous sont considérés actifs.
 */
export const effQty = (qty, reservoirs) =>
  qty.map((n, i) => (!reservoirs || reservoirs[i]?.active ? clamp(n | 0, 0, QTE_MAX) : 0));

/** La règle de répétition de la série tombe-t-elle le jour d (Date) ? (sans tenir compte de la fin) */
export function matchBase(s, d) {
  const diff = dayDiff(pd(s.start), d);
  if (diff < 0) return false;
  switch (s.rep.type) {
    case 'none':
      return diff === 0;
    case 'daily':
      return true;
    case 'interval':
      return diff % Math.max(1, s.rep.n) === 0;
    case 'weekly':
      return s.rep.days.includes(wd(d));
  }
  return false;
}

/** Dernière date possible de la série ('AAAA-MM-JJ'), ou null si elle ne s'arrête jamais. */
export function seriesEnd(s) {
  const r = s.rep;
  if (r.type === 'none') return s.start;
  if (r.end === 'date' && r.until) return r.until;
  if (r.end === 'count') {
    let c = 0;
    let d = pd(s.start);
    for (let i = 0; i < 5000; i++, d = addDays(d, 1)) if (matchBase(s, d) && ++c >= r.count) return ds(d);
  }
  return null;
}

/**
 * Déplie les séries en occurrences sur l'intervalle de jours [from, to[.
 * `from` et `to` : Date ou 'AAAA-MM-JJ'.
 *
 * Occurrence = { key, sid, date, time, qty, dt, rec, created }
 *   key     : `${sid}@${date}` (identifiant stable)
 *   dt      : timestamp (ms) de la prise
 *   rec     : vrai si la série se répète
 *   created : date de création de la série (pour le statut 'past')
 * Les occurrences sans aucune pilule (après effQty) sont ignorées. Résultat trié par heure.
 */
export function expandOccurrences(series, reservoirs, from, to) {
  const out = [];
  const fromD = startDay(toDate(from));
  const toD = toDate(to);
  for (const s of series) {
    const end = seriesEnd(s);
    const endD = end ? pd(end) : null;
    for (let d = new Date(Math.max(fromD, pd(s.start))); d < toD; d = addDays(d, 1)) {
      if (endD && d > endD) break;
      if (!matchBase(s, d)) continue;
      const date = ds(d);
      const ex = s.ex?.[date];
      if (ex && ex.deleted) continue;
      const time = (ex && ex.time) || s.time;
      const qty = effQty((ex && ex.qty) || s.qty, reservoirs);
      if (!qty.some((n) => n > 0)) continue;
      out.push({
        key: s.id + '@' + date,
        sid: s.id,
        date,
        time,
        qty,
        dt: at(date, time).getTime(),
        rec: s.rep.type !== 'none',
        created: s.created,
      });
    }
  }
  return out.sort((a, b) => a.dt - b.dt);
}

/** Découpe une clé 'sid@AAAA-MM-JJ' -> { sid, date } (ou null si la clé est mal formée). */
export function parseKey(key) {
  const i = String(key).lastIndexOf('@');
  if (i <= 0) return null;
  return { sid: key.slice(0, i), date: key.slice(i + 1) };
}

/** Retrouve une occurrence par sa clé (ou null). */
export function findOccurrence(series, reservoirs, key) {
  const k = parseKey(key);
  if (!k || !/^\d{4}-\d{2}-\d{2}$/.test(k.date)) return null;
  const d = pd(k.date);
  return expandOccurrences(series, reservoirs, d, addDays(d, 1)).find((o) => o.key === key) || null;
}

/** Nouvelle série à partir des données de l'éditeur { date, time, qty, rep, note }. */
export const newSeries = (d, { created = Date.now(), id = uid() } = {}) => ({
  id,
  start: d.date,
  time: d.time,
  qty: d.qty,
  rep: d.rep,
  note: d.note ?? '',
  ex: {},
  created,
});

/**
 * Création ou modification d'une prise. Renvoie un NOUVEAU tableau de séries
 * (le tableau reçu n'est pas modifié).
 *
 * @param {object[]} series
 * @param {object|null} occ   occurrence modifiée (null = création) : il faut sid, date, rec
 * @param {object} d          { date, time, qty, rep, note } venant de l'éditeur
 * @param {'one'|'following'|'all'} scope
 *   one       : cette prise uniquement (exception ; la règle ne change pas)
 *   following : cette prise et les suivantes (coupe la série et en crée une nouvelle)
 *   all       : toute la série
 * @param {object} [opts]     { now, makeId } (injectables pour les tests)
 */
export function applyEdit(series, occ, d, scope, { now = Date.now(), makeId = uid } = {}) {
  const out = clone(series);
  const mk = (data) => newSeries(data, { created: now, id: makeId() });

  if (!occ) {
    out.push(mk(d));
    return out;
  }
  const s = out.find((x) => x.id === occ.sid);
  if (!s) return out;
  s.ex = s.ex || {};
  if (!occ.rec) scope = 'all';

  if (scope === 'one') {
    if (d.date !== occ.date) {
      // Prise déplacée à un autre jour : on la retire de la série et on crée une prise unique.
      s.ex[occ.date] = { deleted: true };
      out.push(mk({ ...d, rep: makeRep('none') }));
    } else {
      s.ex[occ.date] = { time: d.time, qty: d.qty };
    }
  } else if (scope === 'following' && occ.date !== s.start) {
    // L'ancienne série s'arrête la veille ; une nouvelle commence avec les nouvelles valeurs.
    s.rep = { ...s.rep, end: 'date', until: ds(addDays(pd(occ.date), -1)) };
    const ns = mk(d);
    for (const k in s.ex) {
      if (k >= occ.date) {
        if (d.date === occ.date) ns.ex[k] = s.ex[k]; // exceptions conservées si pas de décalage
        delete s.ex[k];
      }
    }
    out.push(ns);
  } else {
    // Toute la série (ou "following" depuis la 1re prise, ce qui revient au même).
    const delta = dayDiff(pd(occ.date), pd(d.date));
    Object.assign(s, {
      start: ds(addDays(pd(s.start), delta)),
      time: d.time,
      qty: d.qty,
      rep: d.rep,
      note: d.note ?? '',
    });
    // Sans décalage de date, on garde seulement les prises supprimées ; sinon on efface tout.
    for (const k in s.ex) if (delta !== 0 || !s.ex[k].deleted) delete s.ex[k];
    if (delta !== 0) s.created = now;
  }
  return out;
}

/**
 * Suppression d'une prise. Renvoie un NOUVEAU tableau de séries.
 *   one       : ajoute une exception { deleted: true }
 *   following : la série s'arrête la veille (ou disparaît si c'est sa 1re prise)
 *   all       : supprime la série
 */
export function applyDelete(series, occ, scope) {
  const out = clone(series);
  const s = out.find((x) => x.id === occ.sid);
  if (!s) return out;
  if (!occ.rec || scope === 'all' || (scope === 'following' && occ.date === s.start)) {
    return out.filter((x) => x !== s);
  }
  if (scope === 'one') {
    s.ex = s.ex || {};
    s.ex[occ.date] = { deleted: true };
  } else {
    s.rep = { ...s.rep, end: 'date', until: ds(addDays(pd(occ.date), -1)) };
  }
  return out;
}
