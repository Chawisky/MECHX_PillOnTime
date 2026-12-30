import { describe, it, expect } from 'vitest';
import { occurrenceStatus, buildHistoryIndex } from '../src/status.js';
import { at } from '../src/dates.js';

const MIN = 60000;
const dt = at('2026-03-02', '08:00').getTime();
const occ = { key: 's1@2026-03-02', dt, created: dt - 24 * 60 * MIN }; // série créée la veille
const W = 60; // fenêtre de 60 min

describe('occurrenceStatus', () => {
  it('avant l’heure : upcoming', () => {
    expect(occurrenceStatus(occ, null, dt - 1, W)).toBe('upcoming');
  });

  it('de l’heure à heure + fenêtre (inclus) : due', () => {
    expect(occurrenceStatus(occ, null, dt, W)).toBe('due');
    expect(occurrenceStatus(occ, null, dt + 30 * MIN, W)).toBe('due');
    expect(occurrenceStatus(occ, null, dt + W * MIN, W)).toBe('due');
  });

  it('après la fenêtre : missed', () => {
    expect(occurrenceStatus(occ, null, dt + W * MIN + 1, W)).toBe('missed');
  });

  it('série créée après l’heure de la prise : past', () => {
    const late = { ...occ, created: dt + 2 * 60 * MIN };
    expect(occurrenceStatus(late, null, dt + 3 * 60 * MIN, W)).toBe('past');
    // …mais si la fenêtre n'est pas finie, elle reste "due"
    expect(occurrenceStatus(late, null, dt + 10 * MIN, W)).toBe('due');
  });

  it('l’historique est prioritaire', () => {
    expect(occurrenceStatus(occ, { type: 'dose' }, dt - 10 * MIN, W)).toBe('taken'); // prise en avance
    expect(occurrenceStatus(occ, { type: 'skipped' }, dt, W)).toBe('skipped');
    expect(occurrenceStatus(occ, { type: 'missed' }, dt + 2 * 60 * MIN, W)).toBe('missed');
  });
});

describe('buildHistoryIndex', () => {
  it('indexe dose / skipped / missed par clé, le dernier gagne', () => {
    const idx = buildHistoryIndex([
      { id: 1, type: 'manual', qty: [1, 0, 0] },
      { id: 2, type: 'error', key: 'a@2026-03-02' },
      { id: 3, type: 'missed', key: 'a@2026-03-02' },
      { id: 4, type: 'dose', key: 'a@2026-03-02' },
      { id: 5, type: 'skipped', key: 'b@2026-03-02' },
    ]);
    expect(idx.size).toBe(2);
    expect(idx.get('a@2026-03-02').id).toBe(4);
    expect(idx.get('b@2026-03-02').type).toBe('skipped');
  });

  it('une prise distribuée l’emporte sur un « manquée » noté après (distribution hors ligne)', () => {
    const idx = buildHistoryIndex([
      { id: 1, type: 'dose', key: 'a@2026-03-02' },
      { id: 2, type: 'missed', key: 'a@2026-03-02' },
    ]);
    expect(idx.get('a@2026-03-02').id).toBe(1);
  });
});
