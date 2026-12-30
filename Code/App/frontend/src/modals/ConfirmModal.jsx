// Fenêtre de confirmation générique (repris de confirmModal() du prototype).

import { ModalHead } from '../components/Modal.jsx';
import { useUi } from '../state/ui.jsx';

export function ConfirmModal({ title, body, ok, danger, onOk }) {
  const { closeModal } = useUi();
  return (
    <>
      <ModalHead title={title} />
      <div className="mb">{typeof body === 'string' ? <p style={{ margin: 0 }}>{body}</p> : body}</div>
      <div className="mf">
        <span className="grow" />
        <button className="btn ghost" onClick={() => closeModal()}>
          Annuler
        </button>
        <button
          className={`btn ${danger ? 'danger' : 'primary'}`}
          onClick={() => {
            closeModal(true);
            onOk?.();
          }}
        >
          {ok}
        </button>
      </div>
    </>
  );
}
