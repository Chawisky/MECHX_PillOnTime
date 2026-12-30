// Protection de l'application par un mot de passe (APP_PASSWORD), pour la mise en ligne.
//
// Sans APP_PASSWORD (réseau local) : accès libre, comme avant.
// Avec : POST /api/login { password } dépose un cookie de session signé (valable 30 jours).
// Toute l'API et /ws/app le demandent ; /ws/device (l'ESP32) garde son propre jeton DEVICE_TOKEN.
//
// Le cookie contient seulement sa date d'expiration et une signature HMAC : impossible à
// fabriquer sans SESSION_SECRET. Changer APP_PASSWORD ou SESSION_SECRET déconnecte tout le monde.

import crypto from 'node:crypto';
import express from 'express';

const COOKIE = 'distrib_session';
const DUREE_MS = 30 * 24 * 3600 * 1000;

/** Compare deux textes en temps constant (on ne peut pas deviner le mot de passe lettre par lettre). */
function same(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** Valeur d'un cookie dans l'en-tête Cookie de la requête. */
function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}

/**
 * @param {object} opts
 * @param {string} [opts.password]  APP_PASSWORD ('' = pas de protection)
 * @param {string} [opts.secret]    SESSION_SECRET (sinon dérivé du mot de passe)
 * @param {() => number} [opts.now]
 */
export function createAuth({ password = '', secret = '', now = Date.now } = {}) {
  const enabled = Boolean(password);
  const key = secret || `session:${password}`;
  const sign = (exp) => `${exp}.${crypto.createHmac('sha256', key).update(String(exp)).digest('base64url')}`;

  /** La requête porte-t-elle une session valide ? */
  function isAuthed(req) {
    if (!enabled) return true;
    const token = readCookie(req, COOKIE);
    const exp = Number(token.split('.')[0]);
    return exp > now() && same(token, sign(exp));
  }

  function setCookie(req, res, value, maxAgeS) {
    // Secure : le navigateur ne renvoie le cookie qu'en HTTPS (req.secure est vrai derrière le proxy HTTPS
    // de l'hébergeur grâce à « trust proxy »). En local (http), pas de Secure, sinon le cookie serait ignoré.
    const flags = [`Max-Age=${maxAgeS}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', req.secure ? 'Secure' : ''].filter(Boolean);
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(value)}; ${flags.join('; ')}`);
  }

  const router = express.Router();

  // L'interface demande d'abord si elle doit afficher l'écran de connexion
  router.get('/auth', (req, res) => res.json({ required: enabled, ok: isAuthed(req) }));

  router.post('/login', async (req, res) => {
    if (!enabled) return res.json({ ok: true });
    if (!same(req.body?.password ?? '', password)) {
      await new Promise((r) => setTimeout(r, 1000)); // freine les essais en série
      return res.status(401).json({ error: 'Mot de passe incorrect' });
    }
    setCookie(req, res, sign(now() + DUREE_MS), DUREE_MS / 1000);
    res.json({ ok: true });
  });

  router.post('/logout', (req, res) => {
    setCookie(req, res, '', 0);
    res.json({ ok: true });
  });

  /** Middleware : refuse (401) une requête sans session. */
  const guard = (req, res, next) => (isAuthed(req) ? next() : res.status(401).json({ error: 'Connexion requise', auth: true }));

  return { enabled, isAuthed, router, guard };
}
