// Choix de l'implémentation du stockage selon STORE (json pour l'instant, supabase plus tard).
// Le reste du backend ne connaît que l'interface commune (voir json-store.js).

import { createJsonStore } from './json-store.js';

export async function createStore(config) {
  switch (config.store) {
    case 'json':
      return createJsonStore(config.dataFile);
    default:
      throw new Error(`Stockage inconnu : ${config.store}`);
  }
}
