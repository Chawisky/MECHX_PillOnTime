// Distribution manuelle, en dehors du planning. Port de viewManual().

import { useState } from 'react';
import { QTE_MAX, LETTRES } from '@distributeur/shared';
import { useData } from '../state/data.jsx';
import { useActions } from '../state/actions.jsx';
import { Icon } from '../components/Icon.jsx';
import { Stepper } from '../components/bits.jsx';

// Gardé entre deux visites de l'écran (comme MAN dans le prototype)
let saved = [0, 0, 0];

export function Manual() {
  const { state } = useData();
  const a = useActions();
  const R = state.reservoirs;
  const [qty, setQtyState] = useState(saved);
  const setQty = (q) => {
    saved = q;
    setQtyState(q);
  };
  const total = qty.reduce((x, y, i) => x + (R[i].active ? y : 0), 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Distribution manuelle</h1>
          <p>Distribue des pilules en dehors du planning, comme le menu « Manual drop » du boîtier.</p>
        </div>
      </div>
      <div className="card manual-card">
        <div className="qty-list">
          {R.some((r) => r.active) ? (
            R.map((r, i) =>
              r.active ? (
                <div className="qty-row" key={i}>
                  <span className="res-letter" style={{ '--c': r.color, width: 34, height: 34 }}>
                    {LETTRES[i]}
                  </span>
                  <span className="qn">
                    {r.name}
                    <br />
                    <span className="qs">
                      Stock : {r.stock} pilule{r.stock > 1 ? 's' : ''}
                      {r.motor ? '' : ' · moteur non branché'}
                    </span>
                  </span>
                  <Stepper value={qty[i]} max={QTE_MAX} onChange={(v) => setQty(qty.map((x, k) => (k === i ? v : x)))} />
                </div>
              ) : null,
            )
          ) : (
            <div className="empty">Aucun réservoir actif</div>
          )}
        </div>
        <div className="manual-foot">
          <span className="muted">{total ? `${total} pilule${total > 1 ? 's' : ''} au total` : 'Choisis les quantités'}</span>
          <span className="grow" />
          <button className="btn ghost" onClick={() => setQty([0, 0, 0])}>
            Remettre à zéro
          </button>
          <button className="btn primary lg" onClick={() => a.manualDispense(qty, () => setQty([0, 0, 0]))}>
            <Icon name="pill" />
            Distribuer
          </button>
        </div>
      </div>
    </>
  );
}
