// Suivi d'une distribution (port de dispense() du prototype).
//
// C'est l'ESP32 qui décide (essais, déblocage, abandon) et qui tient le stock : le serveur suit
// ses messages, les montre dans l'app et écrit l'historique.
//
//   1. demande de l'app : envoie CMD:a,b,c      demande du boîtier : l'ESP32 annonce START:a,b,c[,clé]
//   2. suit les messages : ACK, PROG (pilule vue), MISS (essai raté), JAM (déblocage),
//      EMPTY (réservoir vide ou bloqué), SKIP, puis DONE ou ERR
//   3. sans message pendant 6 s : erreur NO_RESPONSE (avant ACK) ou TIMEOUT (après)
//   4. écrit le résultat dans l'historique et prévient les navigateurs
//
// Le stock n'est PAS décompté ici : l'ESP32 envoie STOCK:a,b,c (voir device-sync.js).
// Une seule distribution à la fois. Événements diffusés : dispense.update, dispense.end.

import { effQty, buildCmd, parseLine, uid, ESP_TIMEOUT_MS, DISPENSE_ERRORS } from '@distributeur/shared';
import { getOccurrence } from './agenda.js';
import { HttpError, badRequest, notFound, conflict } from './validate.js';

export function createDispenser({ store, device, events, lock, now = Date.now, timeoutMs = ESP_TIMEOUT_MS, tickMs = 250 }) {
  let D = null; // distribution en cours (ou null)
  let timer = null;

  /** Copie de l'état de la distribution, envoyée aux navigateurs. */
  const snapshot = (d = D) =>
    d && {
      id: d.id,
      qty: d.qty,
      delivered: d.delivered.slice(),
      skips: d.skips.slice(),
      misses: d.misses.slice(),
      jams: d.jams.slice(),
      empties: d.empties.slice(),
      phase: d.phase,
      ack: d.ack,
      info: d.info,
      key: d.key,
      source: d.source,
      sched: d.sched,
      startedAt: d.startedAt,
    };

  const update = () => events.publish('dispense.update', snapshot());

  function onLine(line) {
    if (!D || D.phase !== 'run') return;
    D.last = now();
    const m = parseLine(line);
    switch (m.type) {
      case 'ACK':
        D.ack = true;
        D.info = `Commande acceptée (${m.raw})`;
        return update();
      case 'PROG':
        D.delivered[m.index] = Math.max(D.delivered[m.index], m.current);
        D.info = `Pilule ${m.letter} ${m.current}/${m.total} vue par le capteur`;
        return update();
      case 'MISS':
        D.misses[m.index]++;
        D.info = `Réservoir ${m.letter} : aucune pilule vue, nouvel essai (${m.attempt}/${m.max})`;
        return update();
      case 'JAM':
        D.jams[m.index]++;
        D.info = `Réservoir ${m.letter} : déblocage (recul et secousse)`;
        return update();
      case 'EMPTY':
        if (!D.empties.includes(m.index)) D.empties.push(m.index);
        D.info = `Réservoir ${m.letter} : vide ou bloqué`;
        return update();
      case 'SKIP':
        if (!D.skips.includes(m.index)) D.skips.push(m.index);
        D.info = `Réservoir ${m.letter} : moteur non branché`;
        return update();
      case 'DONE':
        return void finish('done');
      case 'ERR':
        // ERR:BUSY répond à une CMD de l'app arrivée pendant une distribution lancée sur le boîtier :
        // celle du boîtier continue, on ne l'arrête pas.
        if (m.code === 'BUSY' && D.source === 'device') return;
        return void finish('error', m.raw);
      default:
        return; // READY ou message inconnu : on ignore
    }
  }

  function check() {
    if (D && D.phase === 'run' && now() - D.last > timeoutMs) finish('error', D.ack ? 'TIMEOUT' : 'NO_RESPONSE');
  }

  /** Fin de la distribution : historique, alerte de stock bas, événement dispense.end. */
  async function finish(phase, err = '') {
    if (!D || D.phase !== 'run') return; // déjà terminée
    const d = D;
    d.phase = phase; // marqué tout de suite : un 2e appel (DONE + timeout) est ignoré
    d.err = err;
    D = null; // libre tout de suite pour une nouvelle distribution
    clearInterval(timer);
    device.off('line', onLine);

    let entry;
    let low = [];
    await lock(async () => {
      entry = {
        id: uid(),
        t: now(),
        type: phase === 'done' ? (d.key ? 'dose' : 'manual') : 'error',
        qty: d.qty,
        delivered: d.delivered.slice(),
        skips: d.skips.slice(),
        ...(d.misses.some((n) => n > 0) ? { misses: d.misses } : {}),
        ...(d.jams.some((n) => n > 0) ? { jams: d.jams } : {}),
        ...(d.empties.length ? { empties: d.empties } : {}),
        ...(d.key ? { key: d.key, sched: d.sched } : {}),
        ...(d.source === 'device' ? { source: 'device' } : {}),
        ...(phase === 'error' ? { note: DISPENSE_ERRORS[err] || err } : {}),
      };
      await store.addHistory(entry);
      const reservoirs = await store.getReservoirs();
      low = d.qty.map((n, i) => (n > 0 && reservoirs[i].active && reservoirs[i].stock <= reservoirs[i].threshold ? reservoirs[i].name : null)).filter(Boolean);
    }).catch((e) => console.error('Distribution : ', e));

    events.publish('dispense.end', { ...snapshot(d), err, errText: err ? DISPENSE_ERRORS[err] || err : '', low, historyId: entry?.id });
    events.publish('data.changed', { what: ['history', 'reservoirs'] });
  }

  /** Crée la distribution en cours et commence à écouter l'ESP32. */
  function begin({ qty, link, source, ack, info }) {
    D = {
      id: uid(),
      qty,
      delivered: [0, 0, 0],
      skips: [],
      misses: [0, 0, 0], // essais ratés par réservoir (aucune pilule vue)
      jams: [0, 0, 0], // déblocages par réservoir
      empties: [], // réservoirs abandonnés (vides ou bloqués)
      phase: 'run',
      ack,
      info,
      key: link.key ?? null,
      source,
      sched: link.sched ?? null,
      startedAt: now(),
      last: now(),
    };
    device.on('line', onLine);
    timer = setInterval(check, tickMs);
    update();
  }

  return {
    /** Distribution en cours (copie) ou null. */
    current: () => snapshot(),

    /**
     * Distribution demandée dans l'app : envoie CMD. Renvoie tout de suite ; la suite arrive par événements.
     * @param {object} req
     * @param {number[]} [req.qty]  quantités (distribution manuelle)
     * @param {string}   [req.key]  occurrence de l'agenda (les quantités viennent alors de l'agenda)
     */
    start: ({ qty, key } = {}) =>
      lock(async () => {
        if (D) throw conflict('Une distribution est déjà en cours');
        const reservoirs = await store.getReservoirs();
        let occ = null;
        if (key) {
          occ = await getOccurrence(store, key, now());
          if (!occ) throw notFound(`Prise introuvable : ${key}`);
          if (occ.status !== 'due' && occ.status !== 'upcoming') throw conflict(`Cette prise ne peut plus être distribuée (statut : ${occ.status})`);
          qty = occ.qty;
        }
        const q = effQty(qty, reservoirs);
        if (!q.some((n) => n > 0)) throw badRequest('Rien à distribuer');
        const link = occ ? { key: occ.key, sched: occ.dt } : {};

        if (!device.state().connected) {
          const entry = { id: uid(), t: now(), type: 'error', qty: q, delivered: [0, 0, 0], skips: [], ...link, note: DISPENSE_ERRORS.OFFLINE };
          await store.addHistory(entry);
          events.publish('data.changed', { what: ['history'] });
          throw new HttpError(503, DISPENSE_ERRORS.OFFLINE);
        }

        begin({ qty: q, link, source: 'app', ack: false, info: 'Envoi de la commande…' });
        device.send(buildCmd(q));
        return snapshot();
      }),

    /**
     * START:a,b,c[,clé] : l'ESP32 a lancé lui-même une distribution (menu du boîtier).
     * On la suit comme une distribution de l'app. Si l'app venait d'envoyer une commande,
     * l'ESP32 la refuse (ERR:BUSY) : on la termine en erreur.
     */
    adopt({ qty, key }) {
      if (D) finish('error', 'ERR:BUSY');
      begin({ qty, link: {}, source: 'device', ack: true, info: 'Distribution lancée sur le boîtier' });
      if (!key) return Promise.resolve();
      // Prise de l'agenda encore à prendre : elle sera notée « prise ». Fait sous le verrou,
      // donc avant l'écriture de l'historique de finish() (le verrou garde l'ordre d'arrivée).
      const d = D;
      return lock(async () => {
        const occ = await getOccurrence(store, key, now());
        if (occ && ['due', 'upcoming', 'missed'].includes(occ.status)) {
          d.key = occ.key;
          d.sched = occ.dt;
          if (D === d) update();
        }
      }).catch((e) => console.error('Distribution : ', e));
    },

    stop() {
      clearInterval(timer);
      device.off('line', onLine);
    },
  };
}
