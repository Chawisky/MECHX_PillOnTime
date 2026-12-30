// ESP32 simulé (DEVICE_MODE=sim) : répond aux commandes CMD comme esp32_wifi.ino,
// pour tester l'application sans matériel. Port de l'objet Sim du prototype.
//
// Comme le vrai ESP32, il tient le stock : STOCK:a,b,c au démarrage et après chaque pilule
// (il part du stock enregistré au début de chaque commande : les recharges de l'app sont prises en compte).
//
// Durée d'une pilule ≈ 533 pas × 2 × 800 µs + secousse 89 × 4 × 250 µs ≈ 0,94 s, puis pause de 500 ms.
// Le moteur "branché" vient du champ `motor` du réservoir ; la panne simulée du réglage `simFail` :
//   silent : aucune réponse (-> NO_RESPONSE)   stall : se fige après la 1re pilule (-> TIMEOUT)
//   errqty : répond ERR:QTY

import { parseLine, LETTRES, QTE_MAX } from '@distributeur/shared';
import { DeviceLink } from './device-link.js';

export const SIM_TIMING = { boot: 400, ack: 120, pill: 940, pause: 500, skip: 30, done: 60 };

export class SimDevice extends DeviceLink {
  /**
   * @param {object} opts
   * @param {object} opts.store     pour lire les réservoirs (moteur branché) et les réglages (panne)
   * @param {object} [opts.timing]  durées en ms (raccourcies dans les tests)
   */
  constructor({ store, timing = {} }) {
    super('sim');
    this.store = store;
    this.timing = { ...SIM_TIMING, ...timing };
    this.timers = new Set();
  }

  later(ms, fn) {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  start() {
    this.setConnected(true);
    this.log('ESP32 simulé démarré');
    this.later(this.timing.boot, async () => {
      this.receiveLine('READY');
      const reservoirs = await this.store.getReservoirs().catch(() => null);
      if (reservoirs) this.receiveLine(`STOCK:${reservoirs.map((r) => r.stock).join(',')}`);
    });
  }

  stop() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.setConnected(false);
  }

  /** Le "câble" vers l'ESP32 simulé : il reçoit la ligne et y répond plus tard. */
  transmit(line) {
    this.handle(line).catch((e) => this.log('Erreur du simulateur : ' + e.message));
  }

  async handle(line) {
    const msg = parseLine(line);
    if (msg.type !== 'CMD') return; // l'ESP32 ignore tout le reste
    const [settings, reservoirs] = await Promise.all([this.store.getSettings(), this.store.getReservoirs()]);
    const fail = settings.simFail;
    if (fail === 'silent') return; // ESP32 muet
    const T = this.timing;
    const emit = (l) => this.receiveLine(l);

    this.later(T.ack, () => {
      const q = msg.qty;
      if (!q) return emit('ERR:FORMAT');
      if (fail === 'errqty' || q.some((n) => n < 0 || n > QTE_MAX)) return emit('ERR:QTY');
      emit(`ACK:${q.join(',')}`);
      const stock = reservoirs.map((r) => r.stock);
      let t = 0;
      let count = 0;
      for (let i = 0; i < 3; i++) {
        const n = q[i];
        const nom = LETTRES[i];
        if (n <= 0) continue;
        if (!reservoirs[i].motor) {
          t += T.skip;
          this.later(t, () => emit('SKIP:' + nom));
          continue;
        }
        for (let k = 1; k <= n; k++) {
          t += T.pill;
          count++;
          this.later(t, () => {
            emit(`PROG:${nom},${k},${n}`);
            stock[i] = Math.max(0, stock[i] - 1);
            emit(`STOCK:${stock.join(',')}`);
          });
          if (fail === 'stall' && count === 1) return; // l'ESP32 se fige
          t += T.pause;
        }
      }
      this.later(t + T.done, () => emit('DONE'));
    });
  }
}
