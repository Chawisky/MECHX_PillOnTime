// Réglages. Port de openSettings().
// Le choix simulé / réel ne se fait plus ici : c'est DEVICE_MODE dans backend/.env.

import { useState } from 'react';
import { api } from '../api/client.js';
import { useData } from '../state/data.jsx';
import { useUi } from '../state/ui.jsx';
import { useActions } from '../state/actions.jsx';
import { ModalHead } from '../components/Modal.jsx';
import { useAuth } from '../components/LoginGate.jsx';

const WINDOWS = [15, 30, 60, 90, 120];
const winLabel = (m) => (m < 60 ? `${m} minutes` : `${String(m / 60).replace('.', ',')} h`);

export function SettingsModal() {
  const auth = useAuth();
  const { state, device } = useData();
  const { closeModal, confirm } = useUi();
  const a = useActions();
  const [s, setS] = useState(state.settings); // copie locale : l'affichage suit tout de suite
  const sim = device?.mode === 'sim';

  const change = (k, v) => {
    setS((x) => ({ ...x, [k]: v }));
    a.saveSettings({ [k]: v });
  };

  return (
    <>
      <ModalHead title="Réglages" />
      <div className="mb">
        <label className="field">
          <span>Fenêtre pour prendre une dose</span>
          <select value={s.window} onChange={(e) => change('window', Number(e.target.value))}>
            {WINDOWS.map((m) => (
              <option key={m} value={m}>
                {winLabel(m)}
              </option>
            ))}
          </select>
        </label>

        <label className="check">
          <input type="checkbox" checked={s.sound} onChange={(e) => change('sound', e.target.checked)} />
          <span>
            Son du rappel<small>Trois bips quand une prise arrive.</small>
          </span>
        </label>

        <div className="field">
          <span>Liaison avec le distributeur</span>
          <div className="muted" style={{ fontSize: 14 }}>
            {sim ? (
              <>
                <b>ESP32 simulé.</b> Pour piloter le vrai distributeur, mets <code>DEVICE_MODE=ws</code> dans <code>backend/.env</code>.
              </>
            ) : (
              <>
                <b>ESP32 réel (WebSocket)</b> · {device?.connected ? 'connecté' : 'hors ligne'}. L’ESP32 se connecte au serveur sur{' '}
                <code>/ws/device</code>.
              </>
            )}
          </div>
        </div>

        {sim && (
          <label className="field">
            <span>Simuler une panne</span>
            <select value={s.simFail} onChange={(e) => change('simFail', e.target.value)}>
              <option value="none">Aucune : tout fonctionne</option>
              <option value="silent">ESP32 muet (No response)</option>
              <option value="stall">Blocage en cours de distribution (Timeout)</option>
              <option value="errqty">Commande refusée (ERR:QTY)</option>
            </select>
          </label>
        )}

        <label className="check">
          <input type="checkbox" checked={s.serial} onChange={(e) => change('serial', e.target.checked)} />
          <span>
            Afficher le journal série<small>Messages échangés avec l’ESP32, comme le moniteur série.</small>
          </span>
        </label>

        <div className="inline" style={{ borderTop: '1px solid var(--line)', paddingTop: 14 }}>
          <button
            className="btn sm ghost"
            onClick={() =>
              confirm({
                title: 'Effacer l’historique ?',
                body: 'Toutes les prises, oublis et erreurs enregistrés seront supprimés.',
                ok: 'Effacer',
                danger: true,
                onOk: () => a.call(() => api.clearHistory(), 'Historique effacé'),
              })
            }
          >
            Effacer l’historique
          </button>
          <button
            className="btn sm danger-ghost"
            onClick={() =>
              confirm({
                title: 'Tout réinitialiser ?',
                body: 'Agenda, réservoirs, historique et réglages reviendront aux valeurs d’exemple.',
                ok: 'Réinitialiser',
                danger: true,
                onOk: () => a.call(() => api.reset(), 'Données réinitialisées'),
              })
            }
          >
            Tout réinitialiser
          </button>
        </div>
      </div>
      <div className="mf">
        {auth.required && (
          <button className="btn ghost" onClick={() => api.logout().then(() => location.reload())}>
            Se déconnecter
          </button>
        )}
        <span className="grow" />
        <button className="btn primary" onClick={() => closeModal()}>
          Terminé
        </button>
      </div>
    </>
  );
}
