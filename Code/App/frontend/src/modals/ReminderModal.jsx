// Fenêtre de rappel « C’est l’heure de ta prise ». Port de showReminder().
// Fermer sans choisir = reporter de 10 min (géré par ReminderWatcher via onClose).

import { useData } from '../state/data.jsx';
import { useUi } from '../state/ui.jsx';
import { useActions } from '../state/actions.jsx';
import { Icon } from '../components/Icon.jsx';
import { Chips, Meta } from '../components/bits.jsx';

export function ReminderModal({ occ }) {
  const { state } = useData();
  const { closeModal } = useUi();
  const a = useActions();
  const note = state.series.find((s) => s.id === occ.sid)?.note;

  return (
    <>
      <div className="mb" style={{ paddingTop: 26, textAlign: 'center', alignItems: 'center' }}>
        <div className="dz-icon">
          <Icon name="bell" cls="lg" />
        </div>
        <div className="muted" style={{ fontWeight: 600 }}>
          C’est l’heure de ta prise
        </div>
        <div className="reminder-time">{occ.time}</div>
        <Chips qty={occ.qty} reservoirs={state.reservoirs} style={{ justifyContent: 'center' }} />
        {note && <Meta icon="note">{note}</Meta>}
      </div>
      <div className="mf" style={{ justifyContent: 'center' }}>
        <button
          className="btn ghost"
          onClick={() => {
            closeModal(true);
            a.skip(occ);
          }}
        >
          Sauter
        </button>
        <button
          className="btn ghost"
          onClick={() => {
            closeModal(true);
            a.snooze(occ.key, 10, 'Rappel dans 10 minutes');
          }}
        >
          Dans 10 min
        </button>
        <button
          className="btn primary lg"
          onClick={() => {
            closeModal(true);
            a.startDispense({ key: occ.key }, occ.qty);
          }}
        >
          <Icon name="pill" />
          Distribuer
        </button>
      </div>
    </>
  );
}
