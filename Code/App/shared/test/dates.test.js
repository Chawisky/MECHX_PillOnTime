import { describe, it, expect } from 'vitest';
import { ds, pd, addDays, dayDiff, wd, startOfWeek, at, hhmm, isDateStr, isTimeStr } from '../src/dates.js';

describe('dates', () => {
  it('ds et pd sont réciproques', () => {
    expect(ds(pd('2026-03-02'))).toBe('2026-03-02');
    expect(pd('2026-12-31').getDate()).toBe(31);
  });

  it('addDays passe les fins de mois et d’année', () => {
    expect(ds(addDays(pd('2026-01-31'), 1))).toBe('2026-02-01');
    expect(ds(addDays(pd('2026-12-31'), 1))).toBe('2027-01-01');
    expect(ds(addDays(pd('2026-03-01'), -1))).toBe('2026-02-28');
  });

  it('dayDiff compte des jours entiers, même au changement d’heure', () => {
    expect(dayDiff(pd('2026-03-28'), pd('2026-03-30'))).toBe(2); // passage à l'heure d'été le 29
    expect(dayDiff(pd('2026-10-24'), pd('2026-10-26'))).toBe(2); // retour à l'heure d'hiver le 25
    expect(dayDiff(pd('2026-03-05'), pd('2026-03-02'))).toBe(-3);
  });

  it('wd : 0 = lundi, 6 = dimanche', () => {
    expect(wd(pd('2026-03-02'))).toBe(0); // lundi
    expect(wd(pd('2026-03-08'))).toBe(6); // dimanche
    expect(ds(startOfWeek(pd('2026-03-05')))).toBe('2026-03-02');
  });

  it('at et hhmm', () => {
    const d = at('2026-03-02', '08:30');
    expect(d.getHours()).toBe(8);
    expect(d.getMinutes()).toBe(30);
    expect(hhmm(d.getTime())).toBe('08:30');
  });

  it('isDateStr / isTimeStr valident le format', () => {
    expect(isDateStr('2026-02-28')).toBe(true);
    expect(isDateStr('2026-02-30')).toBe(false);
    expect(isDateStr('2026-2-3')).toBe(false);
    expect(isDateStr(20260101)).toBe(false);
    expect(isTimeStr('00:00')).toBe(true);
    expect(isTimeStr('23:59')).toBe(true);
    expect(isTimeStr('24:00')).toBe(false);
    expect(isTimeStr('8:00')).toBe(false);
  });
});
