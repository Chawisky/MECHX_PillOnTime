// Verrou très simple : exécute les fonctions asynchrones une par une, dans l'ordre d'arrivée.
//
// Pourquoi ? Une modification fait "lire -> calculer -> enregistrer". Si deux requêtes
// arrivent en même temps (deux onglets), elles pourraient lire la même version et la
// seconde écraserait la première. Avec le verrou, la seconde attend la fin de la première.

export function createLock() {
  let tail = Promise.resolve();
  return function withLock(fn) {
    const run = tail.then(fn);
    tail = run.catch(() => {}); // une erreur ne bloque pas les suivants
    return run;
  };
}
