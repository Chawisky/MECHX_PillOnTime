// Point d'entrée du serveur : npm run dev -w backend (développement) ou npm start (production).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.js'; // en premier : fixe le fuseau horaire
import { buildServer } from './create-server.js';

if (config.deviceMode === 'ws' && config.deviceToken === 'change-moi') {
  console.warn('Attention : DEVICE_TOKEN vaut encore « change-moi ». Choisis un jeton à toi dans backend/.env.');
}
if (process.env.NODE_ENV === 'production' && !config.appPassword) {
  console.warn('Attention : APP_PASSWORD est vide. En ligne, n’importe qui pourrait ouvrir l’application et distribuer !');
}

/** Adresses IPv4 du PC sur le réseau local (Wi-Fi, Ethernet), pour y accéder depuis le téléphone. */
function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

const srv = await buildServer({ config });

try {
  await srv.listen(config.port);
} catch (e) {
  if (e.code === 'EADDRINUSE') console.error(`Le port ${config.port} est déjà utilisé (un autre serveur tourne ?). Change PORT dans backend/.env.`);
  else console.error(e);
  process.exit(1);
}

if (config.dev) {
  console.log(`Distributeur (développement) : API et WebSockets sur le port ${config.port}`);
  console.log('  l’interface est servie par Vite : http://localhost:5173');
} else if (fs.existsSync(path.join(config.staticDir, 'index.html'))) {
  console.log(`Distributeur : application prête sur http://localhost:${config.port}`);
  for (const ip of lanAddresses()) console.log(`  depuis le téléphone (même Wi-Fi) : http://${ip}:${config.port}`);
} else {
  console.log(`Distributeur : API prête sur http://localhost:${config.port}`);
  console.log('  interface non compilée : lance d’abord « npm run build » à la racine du projet');
}
console.log(`  stockage ${config.store} (${config.dataFile}), fuseau ${config.tz}`);
console.log(config.appPassword ? '  accès protégé par mot de passe (APP_PASSWORD)' : '  accès libre (pas de APP_PASSWORD)');
console.log(
  config.deviceMode === 'sim'
    ? '  appareil : ESP32 simulé'
    : `  appareil : vrai ESP32, à connecter sur ws://<adresse-du-PC>:${config.port}/ws/device?token=…`,
);

// Arrêt propre (Ctrl+C) : on ferme les connexions avant de quitter.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, async () => {
    await srv.close();
    process.exit(0);
  });
}
