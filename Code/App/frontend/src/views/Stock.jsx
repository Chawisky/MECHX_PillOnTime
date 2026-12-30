// Réservoirs : stock, autonomie estimée, recharge. Port de viewStock().

import { ds, startDay, addDays, clamp, LETTRES } from '@distributeur/shared';
import { useData } from '../state/data.jsx';
import { useActions } from '../state/actions.jsx';
import { Bar } from '../components/bits.jsx';

export function Stock({ occs, now }) {
  const { state } = useData();
  const a = useActions();
  const R = state.reservoirs;

  // Consommation moyenne par jour sur les 28 prochains jours
  const t0 = startDay(new Date(now));
  const from = ds(t0);
  const to = ds(addDays(t0, 28));
  const next28 = (occs ?? []).filter((o) => o.date >= from && o.date < to);
  const perDay = [0, 1, 2].map((i) => next28.reduce((s, o) => s + o.qty[i], 0) / 28);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Réservoirs</h1>
          <p>Le stock est tenu par le distributeur : il baisse à chaque pilule vue par le capteur, même hors ligne. Une recharge saisie ici lui est envoyée.</p>
        </div>
      </div>
      <div className="res-grid">
        {R.map((r, i) => {
          const low = r.active && r.stock <= r.threshold;
          const left = perDay[i] > 0 ? Math.floor(r.stock / perDay[i]) : null;
          return (
            <div key={i} className={`card res-card ${r.active ? '' : 'off'}`}>
              <div className="res-head">
                <span className="res-letter" style={{ '--c': r.color }}>
                  {LETTRES[i]}
                </span>
                <div className="res-name grow">
                  {r.name}
                  <small>Réservoir {LETTRES[i]}</small>
                </div>
                {!r.active ? (
                  <span className="badge">Désactivé</span>
                ) : r.stock === 0 ? (
                  <span className="badge danger">Vide</span>
                ) : low ? (
                  <span className="badge warn">Stock bas</span>
                ) : (
                  <span className="badge ok">OK</span>
                )}
              </div>
              <div>
                <div className="res-count">
                  {r.stock}
                  <small> / {r.capacity} pilules</small>
                </div>
                <Bar value={r.capacity ? r.stock / r.capacity : 0} color={low ? 'var(--danger)' : r.color} style={{ marginTop: 10 }} />
                <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
                  {!r.active
                    ? 'Ce réservoir est ignoré par l’agenda.'
                    : left === null
                      ? 'Aucune prise programmée sur ce réservoir.'
                      : `≈ ${left} jour${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''} au rythme actuel (${perDay[i].toFixed(1).replace('.', ',')} / jour)`}
                  {!r.motor && (
                    <>
                      <br />
                      Moteur non branché : l’ESP32 répondra SKIP.
                    </>
                  )}
                </div>
              </div>
              <div className="res-actions">
                <button className="icon-btn bordered" aria-label="Retirer une pilule" onClick={() => a.saveReservoir(i, { stock: clamp(r.stock - 1, 0, 999) })}>
                  −
                </button>
                <button className="icon-btn bordered" aria-label="Ajouter une pilule" onClick={() => a.saveReservoir(i, { stock: clamp(r.stock + 1, 0, 999) })}>
                  +
                </button>
                <button className="btn sm soft" onClick={() => a.saveReservoir(i, { stock: r.capacity }, `${r.name} rempli (${r.capacity})`)}>
                  Remplir
                </button>
                <span className="grow" />
                <button className="btn sm ghost" onClick={() => a.editReservoir(i)}>
                  Modifier
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
