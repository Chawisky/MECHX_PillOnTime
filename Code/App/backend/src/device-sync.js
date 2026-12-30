// Synchronisation avec l'ESP32, le « cerveau » de la distribution.
//
// L'ESP32 fait les distributions (essais, déblocage) et tient le stock, même hors ligne.
// Le serveur garde l'agenda et l'historique, et les tient à jour avec ce que dit l'ESP32.
//
// ESP32 -> serveur
//   START:a,b,c[,clé]   distribution lancée sur le boîtier -> suivie par le dispenser (app + historique)
//   STOCK:a,b,c         stock réel (-1 = inconnu)          -> enregistré (sauf recharge faite dans l'app, voir plus bas)
//   OFF:a,b,c,s[,clé]   distribution faite HORS LIGNE il y a s secondes -> historique
//
// serveur -> ESP32 (envoyés sans bruit : pas dans le journal série)
//   TIME:HH:MM   NEXT:HH:MM,a,b,c,clé (ou NEXT:NONE)   à la connexion, puis à chaque changement
//   STK:A,30     stock modifié dans l'app (recharge)
//
// Qui a raison sur le stock ? `synced[i]` retient la dernière valeur sur laquelle le serveur et
// l'ESP32 étaient d'accord. Si le stock enregistré en diffère, c'est qu'on l'a modifié dans l'app :
// on l'envoie à l'ESP32 (tout de suite, ou à sa reconnexion s'il était hors ligne). Sinon, c'est
// l'ESP32 qui a raison.

import { parseLine, buildTime, buildNext, buildStk, ds, startDay, addDays, clamp, uid } from '@distributeur/shared';
import { listOccurrences, getOccurrence } from './agenda.js';

/** Prochaine prise pour le boîtier : la première prise due, sinon la prochaine d'aujourd'hui. */
export async function nextDoseForDevice(store, now) {
  const t0 = startDay(new Date(now));
  const today = ds(t0);
  const occs = await listOccurrences(store, ds(addDays(t0, -1)), ds(addDays(t0, 1)), now);
  return occs.find((o) => o.status === 'due') || occs.find((o) => o.status === 'upcoming' && o.date === today) || null;
}

export function createDeviceSync({ store, device, dispenser, events, lock, now = Date.now, intervalMs = 30000 }) {
  let last = {}; // derniers TIME / NEXT envoyés (pour n'envoyer que les changements)
  const synced = [null, null, null]; // dernier stock commun serveur / ESP32 (null = pas encore connu)
  let timer = null;
  let unsubscribe = null;

  const changed = (what) => events.publish('data.changed', { what });
  const quiet = (line) => device.send(line, { quiet: true });

  /** STOCK:a,b,c reçu de l'ESP32. */
  async function onStock(m) {
    const stk = [];
    let saved = false;
    await lock(async () => {
      const reservoirs = await store.getReservoirs();
      for (let i = 0; i < 3; i++) {
        const mine = reservoirs[i].stock;
        const editedInApp = synced[i] !== null && mine !== synced[i];
        if (editedInApp || m.stock[i] < 0) {
          // Recharge faite dans l'app (ou ESP32 qui ne connaît pas son stock) : l'app gagne
          synced[i] = mine;
          if (m.stock[i] !== mine) stk.push(buildStk(i, mine));
        } else {
          synced[i] = clamp(m.stock[i], 0, 999);
          if (synced[i] !== mine) {
            await store.saveReservoir(i, { ...reservoirs[i], stock: synced[i] });
            saved = true;
          }
        }
      }
    });
    stk.forEach(quiet);
    if (saved) changed(['reservoirs']);
  }

  /** Stock modifié dans l'app (ou ailleurs) : on prévient l'ESP32 s'il est là. */
  async function pushStock() {
    if (!device.state().connected) return; // il le saura à sa reconnexion (voir onStock)
    // Sous le verrou : un STOCK de l'ESP32 qui arrive en même temps est traité avant ou après, pas pendant
    await lock(async () => {
      const reservoirs = await store.getReservoirs();
      reservoirs.forEach((r, i) => {
        if (synced[i] !== null && r.stock !== synced[i]) {
          synced[i] = r.stock;
          quiet(buildStk(i, r.stock));
        }
      });
    });
  }

  /** OFF : distribution faite hors ligne, ajoutée à l'historique à sa vraie heure. */
  async function onOffline(m) {
    const t = now() - m.ago * 1000;
    await lock(async () => {
      // Prise de l'agenda : notée « prise », sauf si elle était déjà prise ou sautée
      const occ = m.key ? await getOccurrence(store, m.key, t) : null;
      const isDose = occ && occ.status !== 'taken' && occ.status !== 'skipped';
      await store.addHistory({
        id: uid(),
        t,
        type: isDose ? 'dose' : 'manual',
        qty: m.qty,
        delivered: m.qty,
        skips: [],
        source: 'device',
        offline: true,
        ...(isDose ? { key: occ.key, sched: occ.dt } : {}),
      });
    });
    changed(['history']);
  }

  function onLine(line) {
    const m = parseLine(line);
    if (m.type === 'START') return void dispenser.adopt(m);
    const handler = { STOCK: onStock, OFF: onOffline }[m.type];
    handler?.(m).catch((e) => console.error('Synchro ESP32 : ', e));
  }

  /** Envoie l'heure et la prochaine prise si elles ont changé (ou toujours si force). */
  async function pushInfo(force = false) {
    if (!device.state().connected) return;
    try {
      const t = now();
      const lines = { time: buildTime(new Date(t)), next: buildNext(await nextDoseForDevice(store, t)) };
      for (const k of Object.keys(lines)) {
        if (force || lines[k] !== last[k]) {
          quiet(lines[k]);
          last[k] = lines[k];
        }
      }
    } catch (e) {
      console.error('Synchro ESP32 : ', e);
    }
  }

  const onState = (s) => {
    if (s.connected) {
      last = {};
      pushInfo(true);
    }
  };

  return {
    pushInfo,
    start() {
      device.on('line', onLine);
      device.on('state', onState);
      timer = setInterval(pushInfo, intervalMs);
      // Agenda, historique ou stock modifiés : la prochaine prise ou le stock ont peut-être changé
      unsubscribe = events?.subscribe((ev) => {
        if (ev.type !== 'data.changed') return;
        pushInfo();
        if (ev.payload?.what?.some((w) => w === 'reservoirs' || w === 'all')) pushStock().catch((e) => console.error('Synchro ESP32 : ', e));
      });
      pushInfo(true);
    },
    stop() {
      clearInterval(timer);
      unsubscribe?.();
      device.off('line', onLine);
      device.off('state', onState);
    },
  };
}
