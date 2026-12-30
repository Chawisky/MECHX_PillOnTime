import { describe, it, expect } from 'vitest';
import { buildCmd, parseLine, QTE_MAX, buildTime, buildNext, buildStock, buildStk } from '../src/protocol.js';

describe('ESP32 « cerveau » : informations et distributions du boîtier', () => {
  it('START : distribution lancée sur le boîtier', () => {
    expect(parseLine('START:1,0,2,s1@2026-03-02')).toMatchObject({ type: 'START', qty: [1, 0, 2], key: 's1@2026-03-02' });
    expect(parseLine('START:2,0,0')).toMatchObject({ type: 'START', qty: [2, 0, 0], key: null });
    expect(parseLine('START:2,0')).toMatchObject({ type: 'UNKNOWN' });
  });

  it('TIME, NEXT : construction et analyse', () => {
    expect(buildTime(new Date(2026, 2, 2, 8, 5))).toBe('TIME:08:05');
    expect(parseLine('TIME:08:05')).toMatchObject({ type: 'TIME', time: '08:05' });
    expect(parseLine('TIME:8:05')).toMatchObject({ type: 'UNKNOWN' });
    expect(buildNext({ time: '12:00', qty: [1, 0, 2], key: 's1@2026-03-02' })).toBe('NEXT:12:00,1,0,2,s1@2026-03-02');
    expect(buildNext(null)).toBe('NEXT:NONE');
    expect(parseLine('NEXT:12:00,1,0,2,s1@2026-03-02')).toMatchObject({ type: 'NEXT', time: '12:00', qty: [1, 0, 2], key: 's1@2026-03-02' });
    expect(parseLine('NEXT:12:00,1,0,2')).toMatchObject({ type: 'NEXT', qty: [1, 0, 2], key: null });
    expect(parseLine('NEXT:NONE')).toMatchObject({ type: 'NEXT', time: null });
    expect(parseLine('NEXT:12:00')).toMatchObject({ type: 'UNKNOWN' });
  });

  it('STOCK et STK : stock réel de l’ESP32, recharge faite dans l’app', () => {
    expect(buildStock([{ stock: 12 }, { stock: 30 }, { stock: 0 }])).toBe('STOCK:12,30,0');
    expect(parseLine('STOCK:12,-1,0')).toMatchObject({ type: 'STOCK', stock: [12, -1, 0] });
    expect(buildStk(1, 25)).toBe('STK:B,25');
    expect(parseLine('STK:B,25')).toMatchObject({ type: 'STK', index: 1, stock: 25 });
    expect(parseLine('STK:B,-1')).toMatchObject({ type: 'UNKNOWN' });
  });

  it('OFF : distribution faite hors ligne', () => {
    expect(parseLine('OFF:1,0,2,90,s1@2026-03-02')).toMatchObject({ type: 'OFF', qty: [1, 0, 2], ago: 90, key: 's1@2026-03-02' });
    expect(parseLine('OFF:2,0,0,5')).toMatchObject({ type: 'OFF', qty: [2, 0, 0], ago: 5, key: null });
    expect(parseLine('OFF:2,0,0')).toMatchObject({ type: 'UNKNOWN' });
  });
});

describe('buildCmd', () => {
  it('construit la commande', () => {
    expect(buildCmd([2, 0, 1])).toBe('CMD:2,0,1');
    expect(buildCmd([0, 0, QTE_MAX])).toBe('CMD:0,0,10');
  });

  it('refuse les quantités invalides', () => {
    expect(() => buildCmd([11, 0, 0])).toThrow(RangeError);
    expect(() => buildCmd([-1, 0, 0])).toThrow(RangeError);
    expect(() => buildCmd([1.5, 0, 0])).toThrow(RangeError);
    expect(() => buildCmd([1, 0])).toThrow(RangeError);
    expect(() => buildCmd('1,2,3')).toThrow(RangeError);
  });
});

describe('parseLine', () => {
  it('READY et DONE', () => {
    expect(parseLine('READY')).toEqual({ type: 'READY', raw: 'READY' });
    expect(parseLine('DONE')).toEqual({ type: 'DONE', raw: 'DONE' });
  });

  it('ACK', () => {
    expect(parseLine('ACK:2,0,1')).toMatchObject({ type: 'ACK', qty: [2, 0, 1] });
    expect(parseLine('ACK:2,0')).toMatchObject({ type: 'UNKNOWN' });
  });

  it('PROG', () => {
    expect(parseLine('PROG:A,2,3')).toEqual({ type: 'PROG', letter: 'A', index: 0, current: 2, total: 3, raw: 'PROG:A,2,3' });
    expect(parseLine('PROG:C,1,1')).toMatchObject({ index: 2, current: 1, total: 1 });
    expect(parseLine('PROG:D,1,1')).toMatchObject({ type: 'UNKNOWN' });
    expect(parseLine('PROG:A,x,3')).toMatchObject({ type: 'UNKNOWN' });
  });

  it('MISS, JAM, EMPTY : pilule pas tombée, déblocage, réservoir vide', () => {
    expect(parseLine('MISS:A,2,6')).toEqual({ type: 'MISS', letter: 'A', index: 0, attempt: 2, max: 6, raw: 'MISS:A,2,6' });
    expect(parseLine('MISS:A')).toMatchObject({ type: 'UNKNOWN' });
    expect(parseLine('JAM:B')).toMatchObject({ type: 'JAM', index: 1 });
    expect(parseLine('EMPTY:C')).toMatchObject({ type: 'EMPTY', index: 2 });
  });

  it('SKIP', () => {
    expect(parseLine('SKIP:B')).toMatchObject({ type: 'SKIP', letter: 'B', index: 1 });
    expect(parseLine('SKIP:')).toMatchObject({ type: 'UNKNOWN' });
  });

  it('ERR', () => {
    expect(parseLine('ERR:FORMAT')).toMatchObject({ type: 'ERR', code: 'FORMAT' });
    expect(parseLine('ERR:QTY')).toMatchObject({ type: 'ERR', code: 'QTY' });
  });

  it('CMD (côté appareil / simulateur)', () => {
    expect(parseLine('CMD:1,2,3')).toMatchObject({ type: 'CMD', qty: [1, 2, 3] });
    expect(parseLine('CMD:12,0,-1')).toMatchObject({ type: 'CMD', qty: [12, 0, -1] }); // hors bornes : ERR:QTY côté appareil
    expect(parseLine('CMD:1,a,3')).toMatchObject({ type: 'CMD', qty: null }); // format faux : ERR:FORMAT
  });

  it('ignore \\r, \\n et les espaces autour', () => {
    expect(parseLine('DONE\r\n')).toMatchObject({ type: 'DONE', raw: 'DONE' });
    expect(parseLine('  PROG:A,1,2\r')).toMatchObject({ type: 'PROG' });
  });

  it('message inconnu', () => {
    expect(parseLine('Bonjour')).toEqual({ type: 'UNKNOWN', raw: 'Bonjour' });
    expect(parseLine('')).toMatchObject({ type: 'UNKNOWN' });
    expect(parseLine(undefined)).toMatchObject({ type: 'UNKNOWN' });
  });
});
