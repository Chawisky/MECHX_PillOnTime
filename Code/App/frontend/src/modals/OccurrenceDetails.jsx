// Fiche d'une prise (clic sur un événement). Port de openOcc().

import { occurrenceStatus } from '@distributeur/shared';
import { useData } from '../state/data.jsx';
import { useActions } from '../state/actions.jsx';
import { useNow } from '../state/hooks.js';
import { dayLabel, hhmm, repText, occColor } from '../format.js';
import { ModalHead } from '../components/Modal.jsx';
import { Badge, Chips, Dot, Meta } from '../components/bits.jsx';

export function OccurrenceDetails({ occ }) {
  const { state } = useData();
  const a = useActions();
  const now = useNow(5000);
  const R = state.reservoirs;
  const series = state.series.find((s) => s.id === occ.sid);
  const st = occurrenceStatus(occ, occ.record, now, state.settings.window);
  const r = occ.record;

  return (
    <>
      <ModalHead title={`${occ.time} · ${dayLabel(occ.date)}`}>
        <Dot color={occColor(occ, R)} lg />
      </ModalHead>
      <div className="mb">
        <div>
          <Badge status={st} />
        </div>
        <Chips qty={occ.qty} reservoirs={R} />
        {series && <Meta icon="repeat">{repText(series.rep)}</Meta>}
        {series?.note && <Meta icon="note">{series.note}</Meta>}
        {r?.type === 'dose' && (
          <Meta icon="check">
            Distribuée à {hhmm(r.t)}
            {r.t < occ.dt - 60000 ? ' (en avance)' : ''}
          </Meta>
        )}
        {r?.type === 'skipped' && <Meta icon="skip">Sautée volontairement</Meta>}
      </div>
      <div className="mf">
        <button className="btn danger-ghost" onClick={() => a.deleteOcc(occ)}>
          Supprimer
        </button>
        <span className="grow" />
        <button className="btn ghost" onClick={() => a.editOcc(occ)}>
          Modifier
        </button>
        {st === 'due' && (
          <button className="btn primary" onClick={() => a.take(occ)}>
            Distribuer
          </button>
        )}
        {st === 'upcoming' && (
          <button className="btn soft" onClick={() => a.early(occ)}>
            Prendre en avance
          </button>
        )}
      </div>
    </>
  );
}
