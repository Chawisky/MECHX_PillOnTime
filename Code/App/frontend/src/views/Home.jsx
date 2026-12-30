// Accueil : prochaine prise (grand bandeau), alertes de stock, prises du jour, réservoirs.
// Port de viewHome() du prototype.

import { ds } from '@distributeur/shared';
import { useData } from '../state/data.jsx';
import { useActions } from '../state/actions.jsx';
import { cap, fmtLong, dayLabel, rel, qtyText } from '../format.js';
import { Icon } from '../components/Icon.jsx';
import { Badge, Bar, Chips, Dot, Dots, Meta } from '../components/bits.jsx';

export function Home({ occs, now }) {
  const { state } = useData();
  const a = useActions();
  const R = state.reservoirs;
  const winMs = state.settings.window * 60000;
  const noteOf = (o) => state.series.find((s) => s.id === o.sid)?.note;

  const list = occs ?? [];
  const due = list.filter((o) => o.status === 'due');
  const next = due[0] || list.find((o) => o.status === 'upcoming') || null;
  const today = list.filter((o) => o.date === ds(new Date(now)));
  const lows = R.map((r, i) => ({ r, i })).filter((x) => x.r.active && x.r.stock <= x.r.threshold);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Bonjour 👋</h1>
          <p>{cap(fmtLong(new Date(now)))}</p>
        </div>
      </div>

      {lows.map(({ r, i }) => (
        <div key={i} className={`alert ${r.stock === 0 ? 'danger' : ''}`}>
          <Icon name="alert" />
          <div>
            <b>{r.name}</b> : {r.stock === 0 ? 'réservoir vide' : `plus que ${r.stock} pilule${r.stock > 1 ? 's' : ''}`}
          </div>
          <a className="btn sm ghost" href="#stock">
            Recharger
          </a>
        </div>
      ))}

      <div className="home-grid">
        <div>
          {occs && <Hero next={next} due={due} now={now} winMs={winMs} R={R} note={next && noteOf(next)} a={a} />}
          <div className="quick">
            <a href="#manual">
              <span className="qi">
                <Icon name="hand" />
              </span>
              Distribution manuelle
            </a>
            <a href="#agenda">
              <span className="qi">
                <Icon name="cal" />
              </span>
              Voir l’agenda
            </a>
          </div>
        </div>

        <div>
          <div className="card">
            <div className="inline" style={{ marginBottom: 8 }}>
              <h2 className="grow">Aujourd’hui</h2>
              <a className="btn sm ghost" href="#agenda">
                Agenda
              </a>
            </div>
            <div className="timeline">
              {today.length ? (
                today.map((o) => (
                  <button key={o.key} className={`tl-item st-${o.status}`} onClick={() => a.openOcc(o)}>
                    <span className="tl-time">{o.time}</span>
                    <span className="tl-dot" />
                    <span className="tl-txt">
                      <span className="dots">
                        <Dots qty={o.qty} reservoirs={R} />
                      </span>
                      {qtyText(o.qty, R)}
                    </span>
                    <Badge status={o.status} />
                  </button>
                ))
              ) : (
                <div className="empty">{occs ? 'Aucune prise aujourd’hui' : 'Chargement…'}</div>
              )}
            </div>
          </div>

          <div className="card" style={{ marginTop: 20 }}>
            <div className="inline" style={{ marginBottom: 14 }}>
              <h2 className="grow">Réservoirs</h2>
              <a className="btn sm ghost" href="#stock">
                Gérer
              </a>
            </div>
            <div className="mini-stock">
              {R.map((r, i) => {
                if (!r.active) return null;
                const low = r.stock <= r.threshold;
                return (
                  <div className="ms-row" key={i}>
                    <span className="ms-name">
                      <Dot color={r.color} />
                      {r.name}
                    </span>
                    <span className={`tnum ${low ? '' : 'muted'}`} style={low ? { color: 'var(--danger)', fontWeight: 650 } : undefined}>
                      {r.stock} / {r.capacity}
                    </span>
                    <Bar value={r.capacity ? r.stock / r.capacity : 0} color={low ? 'var(--danger)' : r.color} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/** Grand bandeau « Prochaine prise » / « C’est l’heure de la prise ». */
function Hero({ next, due, now, winMs, R, note, a }) {
  if (!next) {
    return (
      <section className="hero">
        <div className="hero-ring" />
        <div className="hero-label">
          <Icon name="cal" cls="sm" /> Prochaine prise
        </div>
        <div className="hero-time" style={{ fontSize: 30, marginTop: 18 }}>
          Aucune prise prévue
        </div>
        <div className="hero-sub">Ajoute une prise dans l’agenda pour recevoir des rappels.</div>
        <div className="hero-actions">
          <button className="btn primary lg" onClick={() => a.newEvent()}>
            <Icon name="plus" />
            Ajouter une prise
          </button>
        </div>
      </section>
    );
  }

  const isDue = next.status === 'due';
  const late = now - next.dt;
  const sub = isDue ? (
    late > 60000 ? (
      <>
        <b>En retard de {rel(late)}</b> · encore {rel(next.dt + winMs - now)} pour la prendre
      </>
    ) : (
      <>
        <b>C’est maintenant</b> · {dayLabel(next.date).toLowerCase()}
      </>
    )
  ) : (
    <>
      {dayLabel(next.date)} · <b>dans {rel(next.dt - now)}</b>
    </>
  );

  return (
    <section className={`hero ${isDue ? 'is-due' : ''}`}>
      <div className="hero-ring" />
      <div className="hero-label">
        {isDue ? (
          <>
            <span className="pulse" /> C’est l’heure de la prise
          </>
        ) : (
          <>
            <Icon name="bell" cls="sm" /> Prochaine prise
          </>
        )}
      </div>
      <div className="hero-time">{next.time}</div>
      <div className="hero-sub">{sub}</div>
      <Chips qty={next.qty} reservoirs={R} />
      {note && (
        <Meta icon="note" style={{ marginTop: 10 }}>
          {note}
        </Meta>
      )}
      <div className="hero-actions">
        {isDue ? (
          <>
            <button className="btn primary lg" onClick={() => a.take(next)}>
              <Icon name="pill" />
              Distribuer maintenant
            </button>
            <button className="btn ghost lg" onClick={() => a.skip(next)}>
              Sauter
            </button>
          </>
        ) : (
          <button className="btn soft lg" onClick={() => a.early(next)}>
            <Icon name="pill" />
            Prendre en avance
          </button>
        )}
      </div>
      {due.length > 1 && (
        <Meta icon="alert" style={{ marginTop: 14 }}>
          {due.length - 1} autre(s) prise(s) en attente
        </Meta>
      )}
    </section>
  );
}
