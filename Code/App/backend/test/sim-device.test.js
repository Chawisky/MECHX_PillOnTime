// L'ESP32 simulé doit répondre comme esp32_wifi.ino.

import { describe, it, expect } from 'vitest';
import { SimDevice } from '../src/device/sim-device.js';
import { FAST_SIM, waitFor } from './helpers.js';

/** Store minimal : réservoirs (moteur branché ?, stock 10) et réglage de panne. */
const fakeStore = (simFail = 'none', motors = [true, true, false]) => ({
  getSettings: async () => ({ simFail }),
  getReservoirs: async () => motors.map((motor) => ({ motor, stock: 10 })),
});

/** Lignes envoyées par le simulateur après `cmd` (sans READY ; sans STOCK sauf si withStock). */
async function run(cmd, store, settleMs = 300, withStock = false) {
  const dev = new SimDevice({ store, timing: FAST_SIM });
  const lines = [];
  dev.on('line', (l) => lines.push(l));
  dev.start();
  await waitFor(() => lines.includes('READY'));
  dev.send(cmd);
  await new Promise((r) => setTimeout(r, settleMs));
  dev.stop();
  return lines.slice(1).filter((l) => withStock || !l.startsWith('STOCK:'));
}

describe('ESP32 simulé', () => {
  it('distribue pilule par pilule, SKIP pour un moteur non branché, puis DONE', async () => {
    expect(await run('CMD:2,1,1', fakeStore())).toEqual(['ACK:2,1,1', 'PROG:A,1,2', 'PROG:A,2,2', 'PROG:B,1,1', 'SKIP:C', 'DONE']);
  });

  it('tient le stock comme le vrai ESP32 : STOCK au démarrage puis après chaque pilule', async () => {
    expect(await run('CMD:2,0,0', fakeStore(), 300, true)).toEqual(['STOCK:10,10,10', 'ACK:2,0,0', 'PROG:A,1,2', 'STOCK:9,10,10', 'PROG:A,2,2', 'STOCK:8,10,10', 'DONE']);
  });

  it('erreurs de commande', async () => {
    expect(await run('CMD:1,x,0', fakeStore(), 50)).toEqual(['ERR:FORMAT']);
    expect(await run('CMD:11,0,0', fakeStore(), 50)).toEqual(['ERR:QTY']);
  });

  it('ignore ce qui n’est pas une commande', async () => {
    expect(await run('BONJOUR', fakeStore(), 50)).toEqual([]);
  });

  it('pannes simulées : silent, stall, errqty', async () => {
    expect(await run('CMD:2,0,0', fakeStore('silent'), 100)).toEqual([]);
    expect(await run('CMD:2,0,0', fakeStore('stall'))).toEqual(['ACK:2,0,0', 'PROG:A,1,2']);
    expect(await run('CMD:2,0,0', fakeStore('errqty'), 50)).toEqual(['ERR:QTY']);
  });

  it('journal série : sortant, entrant, système', async () => {
    const dev = new SimDevice({ store: fakeStore(), timing: FAST_SIM });
    const log = [];
    dev.on('serial', (e) => log.push(`${e.dir} ${e.txt}`));
    expect(dev.send('CMD:1,0,0')).toBe(false); // pas démarré = hors ligne
    dev.start();
    dev.send('CMD:1,0,0');
    await waitFor(() => log.includes('in DONE'));
    dev.stop();
    expect(log[0]).toMatch(/^sys Non envoyé/);
    expect(log).toContain('out CMD:1,0,0');
    expect(log).toContain('in ACK:1,0,0');
  });
});
