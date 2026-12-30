// Utilitaires de dates, repris de la section 1 du prototype.
// Toutes les dates sont en heure LOCALE (celle de TZ côté serveur).
// Une date "texte" a la forme 'AAAA-MM-JJ', une heure la forme 'HH:MM'.

export const pad = (n) => String(n).padStart(2, '0');

/** Date -> 'AAAA-MM-JJ' */
export const ds = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 'AAAA-MM-JJ' -> Date à minuit (heure locale) */
export const pd = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Accepte une Date ou un texte 'AAAA-MM-JJ' et renvoie une Date. */
export const toDate = (x) => (x instanceof Date ? x : pd(x));

/** Même jour, à minuit. */
export const startDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Ajoute n jours (gère correctement les changements d'heure été/hiver). */
export const addDays = (d, n) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};

/** Nombre de jours entre a et b (b - a). Calcul en UTC pour ignorer les changements d'heure. */
export const dayDiff = (a, b) =>
  Math.round(
    (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
      Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) /
      864e5,
  );

/** Jour de la semaine : 0 = lundi … 6 = dimanche. */
export const wd = (d) => (d.getDay() + 6) % 7;

/** Lundi de la semaine de d, à minuit. */
export const startOfWeek = (d) => addDays(startDay(d), -wd(d));

/** ('AAAA-MM-JJ', 'HH:MM') -> Date */
export const at = (date, time) => {
  const d = pd(date);
  const [h, m] = time.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
};

/** Timestamp ou Date -> 'HH:MM' */
export const hhmm = (t) => {
  const d = new Date(t);
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
};

/** Vrai si s est une date valide au format 'AAAA-MM-JJ' (refuse le 31 février, etc.). */
export const isDateStr = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return ds(pd(s)) === s;
};

/** Vrai si s est une heure valide au format 'HH:MM' (00:00 à 23:59). */
export const isTimeStr = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
