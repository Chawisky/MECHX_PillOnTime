import { describe, it, expect } from 'vitest';
import {
  makeRep,
  effQty,
  matchBase,
  seriesEnd,
  expandOccurrences,
  findOccurrence,
  parseKey,
  applyEdit,
  applyDelete,
} from '../src/recurrence.js';
import { pd } from '../src/dates.js';

// Le lundi 2 mars 2026 sert de point de départ.
const CREATED = new Date(2026, 2, 1).getTime();
const RES = [
  { name: 'A', active: true },
  { name: 'B', active: true },
  { name: 'C', active: true },
];

/** Fabrique une série de test. */
const S = (id, start, rep, extra = {}) => ({
  id,
  start,
  time: '08:00',
  qty: [1, 0, 0],
  rep,
  note: '',
  ex: {},
  created: CREATED,
  ...extra,
});

/** Dates des occurrences de `series` sur [from, to[. */
const dates = (series, from, to, res = RES) => expandOccurrences(series, res, from, to).map((o) => o.date);

// Données d'éditeur
const D = (date, time = '09:00', qty = [2, 0, 0], rep = makeRep('daily'), note = '') => ({ date, time, qty, rep, note });

// Générateur d'identifiants prévisible
const ids = () => {
  let i = 0;
  return () => 'new' + ++i;
};
const OPTS = () => ({ now: 999, makeId: ids() });

describe('règles de répétition', () => {
  it('une seule fois', () => {
    expect(dates([S('s', '2026-03-03', makeRep('none'))], '2026-03-01', '2026-03-10')).toEqual(['2026-03-03']);
  });

  it('tous les jours, rien avant le début', () => {
    expect(dates([S('s', '2026-03-03', makeRep('daily'))], '2026-03-01', '2026-03-06')).toEqual([
      '2026-03-03',
      '2026-03-04',
      '2026-03-05',
    ]);
  });

  it('tous les X jours', () => {
    expect(dates([S('s', '2026-03-02', makeRep('interval', { n: 3 }))], '2026-03-01', '2026-03-12')).toEqual([
      '2026-03-02',
      '2026-03-05',
      '2026-03-08',
      '2026-03-11',
    ]);
  });

  it('tous les X jours : le rythme est conservé si la fenêtre commence plus tard', () => {
    expect(dates([S('s', '2026-03-02', makeRep('interval', { n: 3 }))], '2026-03-06', '2026-03-12')).toEqual([
      '2026-03-08',
      '2026-03-11',
    ]);
  });

  it('certains jours de la semaine (lundi et mercredi)', () => {
    expect(dates([S('s', '2026-03-02', makeRep('weekly', { days: [0, 2] }))], '2026-03-01', '2026-03-16')).toEqual([
      '2026-03-02',
      '2026-03-04',
      '2026-03-09',
      '2026-03-11',
    ]);
  });

  it('matchBase ignore les dates avant le début', () => {
    const s = S('s', '2026-03-04', makeRep('daily'));
    expect(matchBase(s, pd('2026-03-03'))).toBe(false);
    expect(matchBase(s, pd('2026-03-04'))).toBe(true);
  });
});

describe('fin de la répétition', () => {
  it('fin à une date (incluse)', () => {
    const s = S('s', '2026-03-02', makeRep('daily', { end: 'date', until: '2026-03-04' }));
    expect(seriesEnd(s)).toBe('2026-03-04');
    expect(dates([s], '2026-03-01', '2026-03-10')).toEqual(['2026-03-02', '2026-03-03', '2026-03-04']);
  });

  it('fin après N prises (jours de la semaine)', () => {
    const s = S('s', '2026-03-02', makeRep('weekly', { days: [0, 4], end: 'count', count: 3 }));
    // lundi 2, vendredi 6, lundi 9 -> 3 prises
    expect(seriesEnd(s)).toBe('2026-03-09');
    expect(dates([s], '2026-03-01', '2026-03-31')).toEqual(['2026-03-02', '2026-03-06', '2026-03-09']);
  });

  it('fin après N prises (tous les X jours)', () => {
    const s = S('s', '2026-03-02', makeRep('interval', { n: 2, end: 'count', count: 2 }));
    expect(seriesEnd(s)).toBe('2026-03-04');
  });

  it('jamais : pas de fin, une seule fois : fin au début', () => {
    expect(seriesEnd(S('s', '2026-03-02', makeRep('daily')))).toBe(null);
    expect(seriesEnd(S('s', '2026-03-02', makeRep('none')))).toBe('2026-03-02');
  });
});

describe('exceptions et quantités', () => {
  it('une prise supprimée disparaît', () => {
    const s = S('s', '2026-03-02', makeRep('daily'), { ex: { '2026-03-03': { deleted: true } } });
    expect(dates([s], '2026-03-02', '2026-03-05')).toEqual(['2026-03-02', '2026-03-04']);
  });

  it('une prise modifiée change d’heure et de quantités, et l’ordre suit l’heure', () => {
    const s = S('s', '2026-03-02', makeRep('daily'), { ex: { '2026-03-03': { time: '07:15', qty: [0, 3, 0] } } });
    const other = S('t', '2026-03-03', makeRep('none'), { time: '07:30' });
    const occ = expandOccurrences([other, s], RES, '2026-03-03', '2026-03-04');
    expect(occ.map((o) => [o.sid, o.time, o.qty])).toEqual([
      ['s', '07:15', [0, 3, 0]],
      ['t', '07:30', [1, 0, 0]],
    ]);
  });

  it('réservoir inactif = 0 ; une prise sans aucune pilule est ignorée', () => {
    const inactiveA = [{ active: false }, { active: true }, { active: true }];
    const s1 = S('s1', '2026-03-02', makeRep('none'), { qty: [2, 1, 0] });
    const s2 = S('s2', '2026-03-02', makeRep('none'), { qty: [2, 0, 0] });
    const occ = expandOccurrences([s1, s2], inactiveA, '2026-03-02', '2026-03-03');
    expect(occ).toHaveLength(1);
    expect(occ[0].qty).toEqual([0, 1, 0]);
  });

  it('effQty borne de 0 à 10', () => {
    expect(effQty([12, -3, 4.7], RES)).toEqual([10, 0, 4]);
    expect(effQty([1, 2, 3])).toEqual([1, 2, 3]);
  });

  it('forme d’une occurrence et changement d’heure', () => {
    const s = S('s', '2026-03-28', makeRep('daily'));
    const occ = expandOccurrences([s], RES, '2026-03-28', '2026-03-31');
    expect(occ[0]).toEqual({
      key: 's@2026-03-28',
      sid: 's',
      date: '2026-03-28',
      time: '08:00',
      qty: [1, 0, 0],
      dt: new Date(2026, 2, 28, 8, 0).getTime(),
      rec: true,
      created: CREATED,
    });
    // Toujours 08:00 heure locale, même après le passage à l'heure d'été du 29 mars.
    expect(occ.map((o) => new Date(o.dt).getHours())).toEqual([8, 8, 8]);
    expect(occ[2].dt - occ[1].dt).toBe(24 * 3600e3);
    expect(occ[1].dt - occ[0].dt).toBe(23 * 3600e3);
  });

  it('findOccurrence et parseKey', () => {
    const s = S('s', '2026-03-02', makeRep('daily'));
    expect(findOccurrence([s], RES, 's@2026-03-05')).toMatchObject({ date: '2026-03-05', sid: 's' });
    expect(findOccurrence([s], RES, 's@2026-03-01')).toBe(null);
    expect(findOccurrence([s], RES, 'nimporte')).toBe(null);
    expect(parseKey('abc@2026-03-02')).toEqual({ sid: 'abc', date: '2026-03-02' });
    expect(parseKey('sans-arobase')).toBe(null);
  });
});

describe('applyEdit', () => {
  const base = () => [S('s', '2026-03-02', makeRep('daily'), { ex: { '2026-03-10': { deleted: true }, '2026-03-12': { time: '10:00', qty: [3, 0, 0] } } })];
  const occOf = (series, date) => findOccurrence(series, RES, 's@' + date);

  it('création', () => {
    const out = applyEdit([], null, D('2026-03-05'), 'all', OPTS());
    expect(out).toEqual([
      { id: 'new1', start: '2026-03-05', time: '09:00', qty: [2, 0, 0], rep: makeRep('daily'), note: '', ex: {}, created: 999 },
    ]);
  });

  it('ne modifie pas le tableau reçu', () => {
    const series = base();
    const copy = JSON.parse(JSON.stringify(series));
    applyEdit(series, occOf(series, '2026-03-05'), D('2026-03-05'), 'following', OPTS());
    applyDelete(series, occOf(series, '2026-03-05'), 'one');
    expect(series).toEqual(copy);
  });

  it('portée "one", même jour : exception, la règle ne change pas', () => {
    const series = base();
    const out = applyEdit(series, occOf(series, '2026-03-05'), D('2026-03-05', '09:30', [0, 2, 0], makeRep('weekly')), 'one', OPTS());
    expect(out).toHaveLength(1);
    expect(out[0].rep).toEqual(makeRep('daily'));
    expect(out[0].ex['2026-03-05']).toEqual({ time: '09:30', qty: [0, 2, 0] });
    expect(occOf(out, '2026-03-05')).toMatchObject({ time: '09:30', qty: [0, 2, 0] });
    expect(occOf(out, '2026-03-06')).toMatchObject({ time: '08:00', qty: [1, 0, 0] });
  });

  it('portée "one", autre jour : prise retirée de la série + prise unique', () => {
    const series = base();
    const out = applyEdit(series, occOf(series, '2026-03-05'), D('2026-03-07'), 'one', OPTS());
    expect(out[0].ex['2026-03-05']).toEqual({ deleted: true });
    expect(out[1]).toMatchObject({ id: 'new1', start: '2026-03-07', time: '09:00', rep: makeRep('none') });
    expect(dates(out, '2026-03-05', '2026-03-06')).toEqual([]);
    expect(dates(out, '2026-03-07', '2026-03-08')).toEqual(['2026-03-07', '2026-03-07']);
  });

  it('portée "following" : coupe la série la veille, nouvelle série avec les exceptions suivantes', () => {
    const series = base();
    const out = applyEdit(series, occOf(series, '2026-03-08'), D('2026-03-08', '09:00', [2, 0, 0]), 'following', OPTS());
    expect(out).toHaveLength(2);
    expect(out[0].rep).toMatchObject({ end: 'date', until: '2026-03-07' });
    expect(out[0].ex).toEqual({});
    expect(out[1]).toMatchObject({ id: 'new1', start: '2026-03-08', time: '09:00', created: 999 });
    expect(out[1].ex).toEqual({ '2026-03-10': { deleted: true }, '2026-03-12': { time: '10:00', qty: [3, 0, 0] } });
    const occ = expandOccurrences(out, RES, '2026-03-06', '2026-03-11');
    expect(occ.map((o) => `${o.date} ${o.time}`)).toEqual(['2026-03-06 08:00', '2026-03-07 08:00', '2026-03-08 09:00', '2026-03-09 09:00']);
  });

  it('portée "following" avec changement de date : les exceptions suivantes sont abandonnées', () => {
    const series = base();
    const out = applyEdit(series, occOf(series, '2026-03-08'), D('2026-03-09'), 'following', OPTS());
    expect(out[1].start).toBe('2026-03-09');
    expect(out[1].ex).toEqual({});
  });

  it('portée "following" sur la 1re prise = toute la série', () => {
    const series = base();
    const out = applyEdit(series, occOf(series, '2026-03-02'), D('2026-03-02'), 'following', OPTS());
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 's', time: '09:00', qty: [2, 0, 0] });
  });

  it('portée "all" sans décalage : on garde les prises supprimées, pas les modifiées', () => {
    const series = base();
    const out = applyEdit(series, occOf(series, '2026-03-05'), D('2026-03-05', '07:00', [1, 1, 0], makeRep('daily'), 'repas'), 'all', OPTS());
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ start: '2026-03-02', time: '07:00', qty: [1, 1, 0], note: 'repas', created: CREATED });
    expect(out[0].ex).toEqual({ '2026-03-10': { deleted: true } });
  });

  it('portée "all" avec décalage : toute la série glisse, exceptions effacées', () => {
    const series = base();
    const out = applyEdit(series, occOf(series, '2026-03-05'), D('2026-03-07'), 'all', OPTS());
    expect(out[0].start).toBe('2026-03-04'); // +2 jours
    expect(out[0].ex).toEqual({});
    expect(out[0].created).toBe(999);
  });

  it('prise non répétée : la portée est toujours "all"', () => {
    const series = [S('u', '2026-03-05', makeRep('none'))];
    const occ = findOccurrence(series, RES, 'u@2026-03-05');
    const out = applyEdit(series, occ, D('2026-03-06', '10:00', [1, 0, 0], makeRep('none')), 'one', OPTS());
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'u', start: '2026-03-06', time: '10:00', ex: {} });
  });

  it('série introuvable : rien ne change', () => {
    const series = base();
    expect(applyEdit(series, { sid: 'zzz', date: '2026-03-05', rec: true }, D('2026-03-05'), 'all', OPTS())).toEqual(series);
  });
});

describe('applyDelete', () => {
  const base = () => [S('s', '2026-03-02', makeRep('daily')), S('t', '2026-03-02', makeRep('none'))];
  const occOf = (series, key) => findOccurrence(series, RES, key);

  it('portée "one" : exception supprimée', () => {
    const series = base();
    const out = applyDelete(series, occOf(series, 's@2026-03-04'), 'one');
    expect(out[0].ex).toEqual({ '2026-03-04': { deleted: true } });
    expect(dates([out[0]], '2026-03-03', '2026-03-06')).toEqual(['2026-03-03', '2026-03-05']);
  });

  it('portée "following" : la série s’arrête la veille', () => {
    const series = base();
    const out = applyDelete(series, occOf(series, 's@2026-03-04'), 'following');
    expect(out[0].rep).toMatchObject({ end: 'date', until: '2026-03-03' });
    expect(dates([out[0]], '2026-03-01', '2026-03-10')).toEqual(['2026-03-02', '2026-03-03']);
  });

  it('portée "following" sur la 1re prise : la série disparaît', () => {
    const series = base();
    const out = applyDelete(series, occOf(series, 's@2026-03-02'), 'following');
    expect(out.map((s) => s.id)).toEqual(['t']);
  });

  it('portée "all" : la série disparaît', () => {
    const series = base();
    expect(applyDelete(series, occOf(series, 's@2026-03-06'), 'all').map((s) => s.id)).toEqual(['t']);
  });

  it('prise non répétée : supprimée quelle que soit la portée', () => {
    const series = base();
    expect(applyDelete(series, occOf(series, 't@2026-03-02'), 'one').map((s) => s.id)).toEqual(['s']);
  });
});
