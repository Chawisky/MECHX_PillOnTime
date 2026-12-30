// Historique : observance sur 7 jours, filtres, liste par jour. Port de viewHistory().

import { useEffect, useState } from 'react';
import { ds } from '@distributeur/shared';
import { api } from '../api/client.js';
import { useData } from '../state/data.jsx';
import { useLocalPref } from '../state/hooks.js';
import { dayLabel, hhmm } from '../format.js';
import { Icon } from '../components/Icon.jsx';
import { Chips } from '../components/bits.jsx';

const FILTERS = {
  all: ['Tout', () => true],
  dose: ['Prises', (h) => h.type === 'dose'],
  missed: ['Manquées', (h) => h.type === 'missed' || h.type === 'skipped'],
  manual: ['Manuelles', (h) => h.type === 'manual'],
  error: ['Erreurs', (h) => h.type === 'error'],
};

export function History({ now }) {
  const { state, version } = useData();
  const R = state.reservoirs;
  const [filter, setFilter] = useLocalPref('historyFilter', 'all');
  const [history, setHistory] = useState(null); // du plus récent au plus ancien

  useEffect(() => {
    let cancelled = false;
    api
      .history(2000)
      .then((h) => !cancelled && setHistory(h))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [version]);

  const all = history ?? [];
  const week = all.filter((h) => h.t >= now - 7 * 864e5);
  const count = (k) => week.filter((h) => h.type === k).length;
  const taken = count('dose');
  const missed = count('missed');
  const skipped = count('skipped');
  const adh = taken + missed + skipped ? Math.round((taken / (taken + missed + skipped)) * 100) + ' %' : '—';
  const list = all.filter((FILTERS[filter] ?? FILTERS.all)[1]).slice(0, 300);

  // Regroupement par jour
  const groups = [];
  for (const h of list) {
    const day = ds(new Date(h.t));
    if (!groups.length || groups[groups.length - 1].day !== day) groups.push({ day, items: [] });
    groups[groups.length - 1].items.push(h);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Historique</h1>
          <p>Sur les 7 derniers jours</p>
        </div>
      </div>
      <div className="stats">
        <div className="card stat">
          <b>{adh}</b>
          <span>Observance</span>
        </div>
        <div className="card stat">
          <b>{taken}</b>
          <span>Prises</span>
        </div>
        <div className="card stat">
          <b style={{ color: missed ? 'var(--danger)' : 'inherit' }}>{missed}</b>
          <span>Manquées</span>
        </div>
        <div className="card stat">
          <b>{skipped}</b>
          <span>Sautées</span>
        </div>
      </div>
      <div className="filters">
        {Object.entries(FILTERS).map(([k, [label]]) => (
          <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {label}
          </button>
        ))}
      </div>
      {groups.length ? (
        groups.map((g) => (
          <div key={g.day}>
            <div className="h-day">{dayLabel(g.day)}</div>
            <div className="card" style={{ padding: 0 }}>
              {g.items.map((h) => (
                <HistoryItem key={h.id} h={h} R={R} />
              ))}
            </div>
          </div>
        ))
      ) : (
        <div className="card empty">{history ? 'Rien pour l’instant. Les distributions, oublis et erreurs apparaîtront ici.' : 'Chargement…'}</div>
      )}
    </>
  );
}

function HistoryItem({ h, R }) {
  const sched = h.sched ? hhmm(h.sched) : '';
  const [icon, title] = {
    dose: ['check', `Prise de ${sched} distribuée${h.t < h.sched - 60000 ? ' en avance' : ''}`],
    manual: ['hand', 'Distribution manuelle'],
    missed: ['x', `Prise de ${sched} manquée`],
    skipped: ['skip', `Prise de ${sched} sautée`],
    error: ['alert', sched ? `Échec de la prise de ${sched}` : 'Échec de distribution'],
  }[h.type] ?? ['alert', h.type];
  let note = h.note || '';
  if (h.skips?.length) note = h.skips.map((i) => R[i].name).join(', ') + ' non distribué(s) : moteur non branché';
  if (h.empties?.length) note = (note ? note + ' · ' : '') + h.empties.map((i) => R[i].name).join(', ') + ' : vide ou bloqué';
  const shown = h.type === 'dose' || h.type === 'manual' || h.type === 'error' ? h.delivered || h.qty : h.qty;

  return (
    <div className="h-item">
      <span className={`h-ico ${h.type}`}>
        <Icon name={icon} />
      </span>
      <div>
        <div className="h-title">
          {title}
          {h.source === 'device' && <span className="muted"> · boîtier{h.offline ? ' (hors ligne)' : ''}</span>}
        </div>
        {note && <div className="h-note">{note}</div>}
        {shown?.some((n) => n > 0) && <Chips qty={shown} reservoirs={R} />}
      </div>
      <span className="h-time">{hhmm(h.t)}</span>
    </div>
  );
}
