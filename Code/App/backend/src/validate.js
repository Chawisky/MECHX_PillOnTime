// Validation des données reçues par l'API.
// Chaque fonction renvoie une valeur propre, ou lève une HttpError (400) avec un message clair.
// Les limites reprennent celles des formulaires du prototype.

import { QTE_MAX, LETTRES, isDateStr, isTimeStr, makeRep, effQty } from '@distributeur/shared';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const badRequest = (msg) => new HttpError(400, msg);
export const notFound = (msg) => new HttpError(404, msg);
export const conflict = (msg) => new HttpError(409, msg);

export const REP_TYPES = ['none', 'daily', 'interval', 'weekly'];
export const END_TYPES = ['never', 'date', 'count'];
export const SCOPES = ['one', 'following', 'all'];
export const WINDOW_CHOICES = [15, 30, 60, 90, 120];
export const SIM_FAILS = ['none', 'silent', 'stall', 'errqty'];
export const HISTORY_TYPES = ['dose', 'manual', 'missed', 'skipped', 'error'];

// ---------- Briques de base ----------

/** Le corps de la requête doit être un objet JSON (absent = objet vide). */
export function object(v, label = 'Corps de la requête') {
  if (v === undefined || v === null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw badRequest(`${label} : objet JSON attendu`);
  return v;
}

export function intIn(v, min, max, label) {
  if (!Number.isInteger(v) || v < min || v > max) throw badRequest(`${label} : nombre entier de ${min} à ${max} attendu`);
  return v;
}

function bool(v, label) {
  if (typeof v !== 'boolean') throw badRequest(`${label} : true ou false attendu`);
  return v;
}

function oneOf(v, allowed, label) {
  if (!allowed.includes(v)) throw badRequest(`${label} : valeurs possibles ${allowed.join(', ')}`);
  return v;
}

/** Refuse les champs inconnus (évite qu'une faute de frappe passe inaperçue). */
function onlyKeys(obj, allowed, label) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) throw badRequest(`${label} : champ inconnu « ${k} »`);
}

export function dateStr(v, label = 'date') {
  if (!isDateStr(v)) throw badRequest(`${label} : date au format AAAA-MM-JJ attendue`);
  return v;
}

export function timeStr(v, label = 'time') {
  if (!isTimeStr(v)) throw badRequest(`${label} : heure au format HH:MM attendue`);
  return v;
}

/** [a, b, c] : 3 entiers de 0 à QTE_MAX. */
export function qty(v, label = 'qty') {
  if (!Array.isArray(v) || v.length !== 3) throw badRequest(`${label} : tableau de 3 quantités attendu (A, B, C)`);
  return v.map((n, i) => intIn(n, 0, QTE_MAX, `${label} ${LETTRES[i]}`));
}

// ---------- Agenda ----------

/** Règle de répétition, normalisée avec makeRep(). `start` sert à vérifier la date de fin. */
export function rep(v, start) {
  if (v === undefined || v === null) return makeRep('none');
  const r = object(v, 'rep');
  const type = oneOf(r.type, REP_TYPES, 'rep.type');
  if (type === 'none') return makeRep('none');

  const out = makeRep(type);
  if (type === 'interval') out.n = intIn(r.n, 2, 60, 'rep.n (tous les X jours)');
  if (type === 'weekly') {
    if (!Array.isArray(r.days) || !r.days.length) throw badRequest('rep.days : choisis au moins un jour');
    const days = r.days.map((d) => intIn(d, 0, 6, 'rep.days (0 = lundi … 6 = dimanche)'));
    out.days = [...new Set(days)].sort((a, b) => a - b);
  }
  out.end = oneOf(r.end ?? 'never', END_TYPES, 'rep.end');
  if (out.end === 'date') {
    out.until = dateStr(r.until, 'rep.until');
    if (out.until < start) throw badRequest('La date de fin doit être après le début');
  }
  if (out.end === 'count') out.count = intIn(r.count, 1, 999, 'rep.count (nombre de prises)');
  return out;
}

/**
 * Données de l'éditeur de prise : { date, time, qty, rep, note }.
 * Il faut au moins une pilule dans un réservoir actif.
 */
export function seriesData(v, reservoirs) {
  const d = object(v, 'data');
  onlyKeys(d, ['date', 'time', 'qty', 'rep', 'note'], 'data');
  const date = dateStr(d.date);
  const time = timeStr(d.time);
  const q = qty(d.qty);
  if (!effQty(q, reservoirs).some((n) => n > 0)) throw badRequest('Ajoute au moins une pilule (dans un réservoir actif)');
  if (d.note !== undefined && typeof d.note !== 'string') throw badRequest('note : texte attendu');
  const note = (d.note || '').trim();
  if (note.length > 80) throw badRequest('note : 80 caractères maximum');
  return { date, time, qty: q, rep: rep(d.rep, date), note };
}

/** Portée d'une modification. Une prise non répétée concerne toujours "toute la série". */
export function scope(v, recurring) {
  if (!recurring) return 'all';
  return oneOf(v, SCOPES, 'scope');
}

// ---------- Réservoirs et réglages ----------

/** Mise à jour partielle d'un réservoir : renvoie le réservoir complet. */
export function reservoirPatch(v, current) {
  const p = object(v);
  onlyKeys(p, ['name', 'color', 'active', 'stock', 'capacity', 'threshold', 'motor'], 'Réservoir');
  const out = { ...current };
  if ('name' in p) {
    if (typeof p.name !== 'string' || !p.name.trim()) throw badRequest('Donne un nom au réservoir');
    out.name = p.name.trim();
    if (out.name.length > 24) throw badRequest('name : 24 caractères maximum');
  }
  if ('color' in p) {
    if (typeof p.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(p.color)) throw badRequest('color : couleur #rrvvbb attendue');
    out.color = p.color;
  }
  if ('active' in p) out.active = bool(p.active, 'active');
  if ('motor' in p) out.motor = bool(p.motor, 'motor');
  if ('stock' in p) out.stock = intIn(p.stock, 0, 999, 'stock');
  if ('capacity' in p) out.capacity = intIn(p.capacity, 1, 999, 'capacity');
  if ('threshold' in p) out.threshold = intIn(p.threshold, 0, 999, 'threshold');
  return out;
}

/** Mise à jour partielle des réglages : renvoie les réglages complets. */
export function settingsPatch(v, current) {
  const p = object(v);
  onlyKeys(p, ['window', 'sound', 'simFail', 'serial'], 'Réglages');
  const out = { ...current };
  if ('window' in p) out.window = oneOf(p.window, WINDOW_CHOICES, 'window (minutes)');
  if ('sound' in p) out.sound = bool(p.sound, 'sound');
  if ('simFail' in p) out.simFail = oneOf(p.simFail, SIM_FAILS, 'simFail');
  if ('serial' in p) out.serial = bool(p.serial, 'serial');
  return out;
}
