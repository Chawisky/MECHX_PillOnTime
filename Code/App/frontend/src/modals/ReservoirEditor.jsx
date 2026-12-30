// Modifier un réservoir. Port de resEditor() / resSave.

import { useState } from 'react';
import { clamp, LETTRES } from '@distributeur/shared';
import { useData } from '../state/data.jsx';
import { useUi } from '../state/ui.jsx';
import { useActions } from '../state/actions.jsx';
import { COLORS } from '../format.js';
import { ModalHead } from '../components/Modal.jsx';

export function ReservoirEditor({ index }) {
  const { state } = useData();
  const { closeModal, toast } = useUi();
  const a = useActions();
  const [f, setF] = useState(() => ({ ...state.reservoirs[index] }));
  const set = (patch) => setF((v) => ({ ...v, ...patch }));

  async function save() {
    const name = f.name.trim();
    if (!name) return toast('Donne un nom au réservoir');
    const ok = await a.saveReservoir(
      index,
      {
        name,
        color: f.color,
        capacity: clamp(parseInt(f.capacity, 10) || 1, 1, 999),
        stock: clamp(parseInt(f.stock, 10) || 0, 0, 999),
        threshold: clamp(parseInt(f.threshold, 10) || 0, 0, 999),
        active: f.active,
        motor: f.motor,
      },
      'Réservoir enregistré',
    );
    if (ok) closeModal(true);
  }

  return (
    <>
      <ModalHead title={'Réservoir ' + LETTRES[index]} />
      <div className="mb">
        <label className="field">
          <span>Nom du médicament</span>
          <input type="text" maxLength={24} value={f.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <div className="field">
          <span>Couleur</span>
          <div className="swatches">
            {COLORS.map((c) => (
              <button type="button" key={c} style={{ '--c': c }} aria-pressed={c === f.color} aria-label={'Couleur ' + c} onClick={() => set({ color: c })} />
            ))}
          </div>
        </div>
        <div className="row2">
          <label className="field">
            <span>Stock actuel</span>
            <input type="number" min="0" max="999" value={f.stock} onChange={(e) => set({ stock: e.target.value })} />
          </label>
          <label className="field">
            <span>Capacité</span>
            <input type="number" min="1" max="999" value={f.capacity} onChange={(e) => set({ capacity: e.target.value })} />
          </label>
        </div>
        <label className="field">
          <span>Alerte quand il reste au plus</span>
          <input type="number" min="0" max="999" value={f.threshold} onChange={(e) => set({ threshold: e.target.value })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} />
          <span>
            Réservoir actif<small>Désactivé, il est ignoré par l’agenda et les distributions.</small>
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked={f.motor} onChange={(e) => set({ motor: e.target.checked })} />
          <span>
            Moteur branché (simulateur)
            <small>
              Équivaut à <code>branche</code> dans le code ESP32. Sinon le simulateur répond SKIP.
            </small>
          </span>
        </label>
      </div>
      <div className="mf">
        <span className="grow" />
        <button className="btn ghost" onClick={() => closeModal()}>
          Annuler
        </button>
        <button className="btn primary" onClick={save}>
          Enregistrer
        </button>
      </div>
    </>
  );
}
