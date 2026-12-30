// Service de l'interface compilée (frontend/dist) en production.
//
// En développement, c'est Vite (port 5173) qui sert l'interface. En production
// (npm run build puis npm start), le backend sert lui-même les fichiers de frontend/dist :
// tout passe par un seul port.

import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const NOT_BUILT = `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Distributeur de pilules</title>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:60px auto;padding:0 20px;color:#1d2b2a">
<h1 style="font-size:22px">L’interface n’est pas encore compilée</h1>
<p>Le serveur fonctionne (l’API répond sur <code>/api</code>), mais le dossier <code>frontend/dist</code> n’existe pas.</p>
<p>À la racine du projet :</p>
<ul><li><code>npm run build</code> puis <code>npm start</code> : version de production, sur ce port ;</li>
<li><code>npm run dev</code> : version de développement, sur <a href="http://localhost:5173">http://localhost:5173</a>.</li></ul>
</body></html>`;

const DEV = `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><title>Distributeur de pilules</title>
<body style="font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:60px auto;padding:0 20px;color:#1d2b2a">
<h1 style="font-size:22px">Mode développement</h1>
<p>Ici, le serveur ne fournit que l’API et les WebSockets. L’interface est servie par Vite, sur le port 5173 :
<a href="http://localhost:5173">http://localhost:5173</a> (ou <code>http://IP-du-PC:5173</code> depuis le téléphone).</p>
</body></html>`;

/** En développement : page qui renvoie vers Vite (port 5173). */
export function devNotice() {
  return (req, res, next) => (req.method === 'GET' ? res.type('html').send(DEV) : next());
}

/**
 * Renvoie un middleware Express qui sert `dir` (ou une page d'aide si le build manque).
 * Le dossier est vérifié à chaque requête de page : pas besoin de redémarrer après un build.
 */
export function serveFrontend(dir) {
  const index = path.join(dir, 'index.html');
  // Les fichiers de assets/ ont un nom qui change à chaque build (ex. index-Dek91sWW.js) :
  // le navigateur peut les garder en cache longtemps. index.html, lui, doit toujours être relu.
  const files = express.static(dir, {
    index: false,
    setHeaders: (res, file) => {
      if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  });

  return [
    files,
    (req, res, next) => {
      // Les autres GET (/, /index.html…) reçoivent la page de l'application.
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (!fs.existsSync(index)) return res.status(503).type('html').send(NOT_BUILT);
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(index);
    },
  ];
}
