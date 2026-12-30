// Construction de l'application Express (sans la démarrer).
// Séparée de server.js pour que les tests puissent créer une app avec un store temporaire.

import express from 'express';
import { createEvents } from './events.js';
import { createLock } from './lock.js';
import { HttpError } from './validate.js';
import { stateRoutes } from './routes/state.js';
import { agendaRoutes } from './routes/agenda.js';
import { reservoirRoutes } from './routes/reservoirs.js';
import { settingsRoutes } from './routes/settings.js';
import { historyRoutes } from './routes/history.js';
import { dispenseRoutes } from './routes/dispense.js';
import { serveFrontend, devNotice } from './static.js';
import { createAuth } from './auth.js';

/**
 * @param {object} deps
 * @param {object} deps.store            stockage (voir store/json-store.js)
 * @param {object} [deps.events]         bus d'événements
 * @param {Function} [deps.lock]         verrou partagé (voir lock.js)
 * @param {() => number} [deps.now]      horloge (injectable pour les tests)
 * @param {object} [deps.device]         liaison avec l'appareil (voir device/)
 * @param {object} [deps.dispenser]      séquence de distribution (sans elle : pas de route /dispense)
 * @param {string|false} [deps.staticDir] interface compilée à servir (frontend/dist) en production ;
 *                                        false = mode développement (page qui renvoie vers Vite)
 * @param {object} [deps.auth]           protection par mot de passe (voir auth.js ; par défaut : aucune)
 * @param {number|boolean} [deps.trustProxy] derrière le proxy HTTPS d'un hébergeur : 1 (voir TRUST_PROXY)
 */
export function createApp({ store, events = createEvents(), lock = createLock(), now = Date.now, device, dispenser, staticDir, auth = createAuth(), trustProxy = false } = {}) {
  const ctx = {
    store,
    events,
    now,
    lock,
    dispenser,
    device: device ?? { state: () => ({ mode: 'sim', connected: true, since: null }) },
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy); // adresse et HTTPS du visiteur lus dans les en-têtes du proxy
  app.use(express.json({ limit: '100kb' }));

  const api = express.Router();
  api.get('/health', (req, res) => res.json({ ok: true })); // pour l'hébergeur : le serveur répond-il ?
  api.use(auth.router); // /auth, /login, /logout
  api.use(auth.guard); // tout le reste demande une session (si APP_PASSWORD est défini)
  api.use(stateRoutes(ctx));
  api.use(agendaRoutes(ctx));
  api.use(reservoirRoutes(ctx));
  api.use(settingsRoutes(ctx));
  api.use(historyRoutes(ctx));
  if (dispenser) api.use(dispenseRoutes(ctx));
  api.use((req, res) => res.status(404).json({ error: `Route inconnue : ${req.method} ${req.originalUrl}` }));
  app.use('/api', api);

  // Tout le reste : l'interface compilée (production)
  if (staticDir) app.use(serveFrontend(staticDir));
  else if (staticDir === false) app.use(devNotice());

  // Toutes les erreurs finissent ici et repartent en JSON { error }.
  // (Express 5 transmet automatiquement les erreurs des fonctions async.)
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Corps de la requête : JSON invalide' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Requête trop volumineuse' });
    console.error(err);
    res.status(500).json({ error: 'Erreur interne du serveur' });
  });

  return app;
}
