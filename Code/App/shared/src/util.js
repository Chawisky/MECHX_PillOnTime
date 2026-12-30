// Petits utilitaires sans rapport avec les dates.

/** Borne une valeur entre a et b. */
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Identifiant court et (pratiquement) unique, comme dans le prototype. */
export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-5);

/** Copie profonde d'une donnée JSON (séries, réservoirs…). */
export const clone = (x) => JSON.parse(JSON.stringify(x));
