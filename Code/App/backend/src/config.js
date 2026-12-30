// Lecture de la configuration (fichier backend/.env + variables d'environnement).
// Ce module doit être importé EN PREMIER par server.js : il fixe le fuseau horaire
// (TZ) avant que la moindre date ne soit calculée.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

/** Dossier backend/ */
export const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Les variables déjà définies dans l'environnement sont prioritaires sur le .env.
dotenv.config({ path: path.join(BACKEND_DIR, '.env'), quiet: true });

// Node prend en compte un changement de process.env.TZ immédiatement.
if (!process.env.TZ) process.env.TZ = 'Europe/Paris';

const env = process.env;

function oneOf(name, value, allowed) {
  if (!allowed.includes(value)) {
    throw new Error(`Configuration : ${name}=${value} invalide (valeurs possibles : ${allowed.join(', ')})`);
  }
  return value;
}

export const config = {
  port: parseInt(env.PORT, 10) || 3000,
  tz: env.TZ,
  store: oneOf('STORE', env.STORE || 'json', ['json']),
  dataFile: path.resolve(BACKEND_DIR, env.DATA_FILE || 'data/db.json'),
  deviceMode: oneOf('DEVICE_MODE', env.DEVICE_MODE || 'sim', ['sim', 'ws']),
  deviceToken: env.DEVICE_TOKEN || '',
  // Mise en ligne : mot de passe de l'app ('' = accès libre), secret des sessions, proxy HTTPS de l'hébergeur
  appPassword: env.APP_PASSWORD || '',
  sessionSecret: env.SESSION_SECRET || '',
  trustProxy: parseInt(env.TRUST_PROXY, 10) || false,
  // Développement (npm run dev) : le script passe --dev, l'interface est servie par Vite
  dev: process.argv.includes('--dev'),
  // Interface compilée par « npm run build », servie en production (npm start)
  staticDir: path.resolve(BACKEND_DIR, '..', 'frontend', 'dist'),
};
