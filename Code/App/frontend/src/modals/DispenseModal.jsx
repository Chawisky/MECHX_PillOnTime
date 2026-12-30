// Fenêtre de distribution. Port de dispenseHTML().
// Elle suit les événements du serveur (dispense.update / dispense.end) : elle s'ouvre donc
// dans TOUS les onglets et appareils, même si la distribution a été lancée ailleurs.
// Pendant la distribution, on ne peut pas la fermer.

import { useEffect } from 'react';
import { DISPENSE_ERRORS } from '@distributeur/shared';
import { useData } from '../state/data.jsx';
import { useActions } from '../state/actions.jsx';
import { hhmm } from '../format.js';
import { Icon } from '../components/Icon.jsx';
import { Bar, Dot } from '../components/bits.jsx';
import { ModalFrame } from '../components/Modal.jsx';

export function DispenseOverlay() {
  const { dispense: D, setDispense, state, device } = useData();
  const a = useActions();
  const running = D?.phase === 'run';
  const close = () => !running && setDispense(null);

  useEffect(() => {
    if (!D || running) return;
    const onKey = (e) => e.key === 'Escape' && setDispense(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [D, running, setDispense]);

  if (!D) return null;
  const R = state.reservoirs;
  const done = D.phase === 'done';

  const icon = running ? (
    <div className="dz-icon run">
      <Icon name="loader" cls="lg" />
    </div>
  ) : done ? (
    <div className="dz-icon ok">
      <Icon name="check" cls="lg" />
    </div>
  ) : (
    <div className="dz-icon err">
      <Icon name="alert" cls="lg" />
    </div>
  );
  const title = running ? 'Distribution en cours…' : done ? 'Terminé !' : 'Erreur ESP32';
  const sub = running
    ? (D.key ? `Prise de ${D.sched ? hhmm(D.sched) : ''}` : 'Distribution manuelle') + (D.source === 'device' ? ' · depuis le boîtier' : '')
    : done
      ? D.empties?.length
        ? 'Distribution incomplète : un réservoir semble vide ou bloqué.'
        : D.skips.length
        ? 'Distribution partielle : certains réservoirs n’ont pas de moteur.'
        : 'Les pilules sont prêtes à être prises.'
      : D.errText || DISPENSE_ERRORS[D.err] || D.err;
  const simFailOn = !running && !done && device?.mode === 'sim' && state.settings.simFail !== 'none';

  return (
    <ModalFrame onBackdrop={close}>
      <div className="mb dz" style={{ paddingTop: 22 }}>
        <div className="dz-top">
          {icon}
          <h2>{title}</h2>
          <div className="muted">{sub}</div>
        </div>
        {D.qty.map((n, i) => {
          if (!n) return null;
          const skipped = D.skips.includes(i);
          const empty = D.empties?.includes(i); // essais ratés même après déblocage : vide ou bloqué
          const misses = D.misses?.[i] || 0; // essais où aucune pilule n'a été vue
          const jams = D.jams?.[i] || 0; // déblocages (recul + secousse)
          return (
            <div key={i}>
              <div className="dz-row">
                <Dot color={R[i].color} />
                <span className="grow">{R[i].name}</span>
                {skipped ? (
                  <span className="badge warn">Moteur non branché</span>
                ) : empty ? (
                  <span className="badge danger">
                    Vide ou bloqué · {D.delivered[i]} / {n}
                  </span>
                ) : (
                  <span className="tnum">
                    {D.delivered[i]} / {n}
                  </span>
                )}
              </div>
              <Bar value={skipped ? 0 : D.delivered[i] / n} color={R[i].color} style={{ marginTop: 6 }} />
              {misses > 0 && (
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  {misses} essai{misses > 1 ? 's' : ''} sans pilule : le moteur a recommencé
                  {jams > 0 && ` · ${jams} déblocage${jams > 1 ? 's' : ''}`}
                </div>
              )}
            </div>
          );
        })}
        {running && <div className="dz-status">{D.info}</div>}
      </div>
      <div className="mf">
        {running ? (
          <span className="muted" style={{ fontSize: 13 }}>
            Ne retire pas le gobelet pendant la distribution.
          </span>
        ) : (
          <>
            <span className="grow" />
            {simFailOn && (
              <button
                className="btn ghost"
                onClick={() => {
                  setDispense(null);
                  a.openSettings();
                }}
              >
                Réglages de simulation
              </button>
            )}
            <button className="btn primary" onClick={close}>
              Fermer
            </button>
          </>
        )}
      </div>
    </ModalFrame>
  );
}
