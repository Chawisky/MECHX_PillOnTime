// Choix de la portée pour modifier / supprimer une prise répétée. Port de scopeModal().

import { useState } from 'react';
import { api } from '../api/client.js';
import { useUi } from '../state/ui.jsx';
import { useActions } from '../state/actions.jsx';
import { ModalHead } from '../components/Modal.jsx';

/** kind : 'edit' (avec data) ou 'delete'. */
export function ScopeDialog({ kind, occ, data }) {
  const { closeModal } = useUi();
  const a = useActions();
  const [scope, setScope] = useState('one');
  const edit = kind === 'edit';
  const verb = edit ? 'Modifier' : 'Supprimer';

  async function ok() {
    const done = edit
      ? await a.call(() => api.editOccurrence(occ.key, scope, data), 'Prise enregistrée')
      : await a.call(() => api.deleteOccurrence(occ.key, scope), 'Prise supprimée');
    if (done) closeModal(true);
  }

  const radio = (v, label) => (
    <label>
      <input type="radio" name="scope" value={v} checked={scope === v} onChange={() => setScope(v)} />
      {label}
    </label>
  );

  return (
    <>
      <ModalHead title={`${verb} une prise répétée`} />
      <div className="mb">
        <div className="radio-list">
          {radio('one', 'Cette prise uniquement')}
          {radio('following', 'Cette prise et les suivantes')}
          {radio('all', 'Toutes les prises de la série')}
        </div>
        {edit && (
          <div className="muted" style={{ fontSize: 13 }}>
            « Cette prise uniquement » ne change pas la règle de répétition.
          </div>
        )}
      </div>
      <div className="mf">
        <span className="grow" />
        <button className="btn ghost" onClick={() => closeModal()}>
          Annuler
        </button>
        <button className={`btn ${edit ? 'primary' : 'danger'}`} onClick={ok}>
          {verb}
        </button>
      </div>
    </>
  );
}
