// Écoute les rappels envoyés par le serveur ('reminder', toutes les 30 s pour une prise due)
// et ouvre la fenêtre de rappel, sauf si une autre fenêtre ou une distribution est affichée
// (comme checkReminder() du prototype). Fermer la fenêtre reporte le rappel de 10 min.

import { useEffect, useRef } from 'react';
import { useData } from '../state/data.jsx';
import { useUi } from '../state/ui.jsx';
import { useActions } from '../state/actions.jsx';
import { ReminderModal } from '../modals/ReminderModal.jsx';
import { beep } from './sound.js';

export function ReminderWatcher() {
  const { onEvent, dispense, state } = useData();
  const { isModalOpen, openModal } = useUi();
  const actions = useActions();

  // Valeurs à jour lisibles depuis l'abonnement (créé une seule fois).
  const cur = useRef();
  cur.current = { dispense, isModalOpen, openModal, actions, sound: state.settings.sound };

  useEffect(
    () =>
      onEvent((ev) => {
        if (ev.type !== 'reminder') return;
        const c = cur.current;
        if (c.dispense || c.isModalOpen()) return;
        if (c.sound) beep();
        const o = ev.payload;
        c.openModal(<ReminderModal occ={o} />, { onClose: () => c.actions.snooze(o.key, 10) });
      }),
    [onEvent],
  );
  return null;
}
