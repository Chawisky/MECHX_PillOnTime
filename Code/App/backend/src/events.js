// Bus d'événements interne au serveur : { type, payload }.
// Les routes, la distribution et le planificateur publient ici (ex. 'data.changed' après une modification) ;
// /ws/app (app-socket.js) relaie ces événements aux navigateurs, device-sync.js les écoute aussi.

import { EventEmitter } from 'node:events';

export function createEvents() {
  const em = new EventEmitter();
  em.setMaxListeners(0); // un abonné par navigateur connecté : pas de limite
  return {
    publish(type, payload = {}) {
      em.emit('event', { type, payload });
    },
    /** @returns une fonction pour se désabonner */
    subscribe(fn) {
      em.on('event', fn);
      return () => em.off('event', fn);
    },
  };
}
