// Petits composants d'affichage réutilisés partout : pastilles, puces, badge, barre, compteur.

import { clamp } from '@distributeur/shared';
import { ST_LABEL } from '../format.js';
import { Icon } from './Icon.jsx';

/** Pastille de couleur. */
export const Dot = ({ color, lg = false }) => <i className={`dot${lg ? ' lg' : ''}`} style={{ '--c': color }} />;

/** Une pastille par réservoir utilisé. */
export const Dots = ({ qty, reservoirs }) => qty.map((n, i) => (n > 0 ? <Dot key={i} color={reservoirs[i].color} /> : null));

/** Puces « 2 × Doliprane ». */
export function Chips({ qty, reservoirs, style }) {
  return (
    <div className="chips" style={style}>
      {qty.map((n, i) =>
        n > 0 ? (
          <span className="chip" key={i}>
            <Dot color={reservoirs[i].color} />
            <b>{n}</b> × {reservoirs[i].name}
          </span>
        ) : null,
      )}
    </div>
  );
}

/** Badge de statut d'une prise. */
export function Badge({ status }) {
  const [label, cls] = ST_LABEL[status] || [status, ''];
  return <span className={`badge ${cls}`}>{label}</span>;
}

/** Barre de progression (0..1). */
export function Bar({ value, color, style }) {
  return (
    <div className="bar" style={style}>
      <i style={{ width: `${clamp(value, 0, 1) * 100}%`, '--c': color }} />
    </div>
  );
}

/** Compteur − valeur + */
export function Stepper({ value, onChange, min = 0, max = 10 }) {
  return (
    <div className="stepper">
      <button type="button" aria-label="Moins" onClick={() => onChange(clamp(value - 1, min, max))}>
        −
      </button>
      <output>{value}</output>
      <button type="button" aria-label="Plus" onClick={() => onChange(clamp(value + 1, min, max))}>
        +
      </button>
    </div>
  );
}

/** Ligne d'information avec icône (fiche de prise, rappel…). */
export const Meta = ({ icon, children, style }) => (
  <div className="meta" style={style}>
    <Icon name={icon} cls="sm" /> {children}
  </div>
);

/** Avertissement « stock insuffisant d'après le compteur ». */
export function StockWarn({ qty, reservoirs }) {
  const w = qty.map((n, i) => (n > reservoirs[i].stock ? reservoirs[i].name : null)).filter(Boolean);
  if (!w.length) return null;
  return (
    <div className="alert" style={{ margin: 0 }}>
      <Icon name="alert" />
      <div>Stock insuffisant d’après le compteur : {w.join(', ')}.</div>
    </div>
  );
}
