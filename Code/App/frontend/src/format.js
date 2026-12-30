// Mise en forme des dates, quantités et règles de répétition (repris du prototype).

import { pad, pd, startDay, dayDiff, hhmm } from '@distributeur/shared';

export { pad, hhmm };
export const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
export const JOURS_1 = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
export const COLORS = ['#2f9e8f', '#e0a43a', '#8a74c9', '#4f86c6', '#d9706b', '#6aa84f'];

export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const fmtLong = (d) => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtShort = (d) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

/** 'AAAA-MM-JJ' -> « Aujourd’hui », « Demain », « Hier » ou « Lundi 2 mars ». */
export function dayLabel(date, now = new Date()) {
  const diff = dayDiff(startDay(now), pd(date));
  if (diff === 0) return 'Aujourd’hui';
  if (diff === 1) return 'Demain';
  if (diff === -1) return 'Hier';
  return cap(fmtLong(pd(date)));
}

/** Durée lisible : « 5 min », « 2 h 05 », « 3 jours ». */
export function rel(ms) {
  const m = Math.round(Math.abs(ms) / 60000);
  if (m < 1) return 'moins d’une minute';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h < 24) return r ? `${h} h ${pad(r)}` : `${h} h`;
  const j = Math.round(h / 24);
  return `${j} jour${j > 1 ? 's' : ''}`;
}

/** Texte de la règle de répétition : « Tous les jours · jusqu’au 3 avr. ». */
export function repText(r) {
  if (!r) return '';
  let t = {
    none: 'Une seule fois',
    daily: 'Tous les jours',
    interval: `Tous les ${r.n} jours`,
    weekly:
      'Chaque semaine : ' +
      r.days
        .slice()
        .sort()
        .map((i) => JOURS[i].toLowerCase())
        .join(', '),
  }[r.type];
  if (r.type !== 'none') {
    if (r.end === 'date' && r.until) t += ` · jusqu’au ${fmtShort(pd(r.until))}`;
    if (r.end === 'count') t += ` · ${r.count} prises`;
  }
  return t;
}

/** « 2 Doliprane · 1 Vitamine D » */
export const qtyText = (q, reservoirs) =>
  q
    .map((n, i) => (n > 0 ? `${n} ${reservoirs[i].name}` : ''))
    .filter(Boolean)
    .join(' · ');

/** Couleur d'une prise = couleur du premier réservoir utilisé. */
export const occColor = (o, reservoirs) => reservoirs[Math.max(0, o.qty.findIndex((n) => n > 0))].color;

/** Libellé et style du badge de statut. */
export const ST_LABEL = {
  taken: ['Prise', 'ok'],
  due: ['À prendre', 'primary'],
  upcoming: ['À venir', ''],
  missed: ['Manquée', 'danger'],
  skipped: ['Sautée', ''],
  past: ['Passée', ''],
};
