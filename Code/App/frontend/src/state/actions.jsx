// Les actions de l'utilisateur, regroupées (port de l'objet ACTIONS du prototype).
// Chaque action passe par l'API ; l'affichage se met à jour via 'data.changed'.

import { effQty } from '@distributeur/shared';
import { api } from '../api/client.js';
import { dayLabel } from '../format.js';
import { Chips, StockWarn } from '../components/bits.jsx';
import { OccurrenceDetails } from '../modals/OccurrenceDetails.jsx';
import { EventEditor } from '../modals/EventEditor.jsx';
import { ScopeDialog } from '../modals/ScopeDialog.jsx';
import { SettingsModal } from '../modals/SettingsModal.jsx';
import { ReservoirEditor } from '../modals/ReservoirEditor.jsx';
import { useData } from './data.jsx';
import { useUi } from './ui.jsx';

export function useActions() {
  const { openModal, confirm, toast } = useUi();
  const { state, refresh, setDispense } = useData();
  const reservoirs = state?.reservoirs ?? [];

  /** Appelle l'API ; en cas d'erreur, affiche le message du serveur. Renvoie true si ça a marché. */
  async function call(fn, okMsg) {
    try {
      await fn();
      refresh();
      if (okMsg) toast(okMsg);
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    }
  }

  /** Lance une distribution. La fenêtre de progression s'ouvre grâce aux événements du serveur. */
  async function startDispense(body, qty) {
    try {
      await api.dispense(body);
    } catch (e) {
      // ESP32 hors ligne : on affiche la fenêtre d'erreur comme le prototype
      if (e.status === 503) {
        setDispense({ id: 'hors-ligne', phase: 'error', err: 'OFFLINE', errText: e.message, qty, delivered: [0, 0, 0], skips: [], key: body.key ?? null });
      } else toast(e.message);
      refresh();
    }
  }

  const snooze = (key, minutes = 10, msg) => call(() => api.snooze(key, minutes), msg);
  const occBody = (o) => (
    <>
      <Chips qty={o.qty} reservoirs={reservoirs} />
      <StockWarn qty={o.qty} reservoirs={reservoirs} />
    </>
  );

  return {
    call,
    snooze,
    startDispense,

    /** Distribuer une prise due (avec confirmation ; « Annuler » reporte de 5 min). */
    take: (o) =>
      confirm({
        title: `Distribuer la prise de ${o.time} ?`,
        body: occBody(o),
        ok: 'Distribuer',
        onOk: () => startDispense({ key: o.key }, o.qty),
        onCancel: () => snooze(o.key, 5),
      }),

    /** Prendre en avance une prise à venir. */
    early: (o) =>
      confirm({
        title: 'Prendre en avance ?',
        body: (
          <>
            <p style={{ margin: 0 }}>
              La prise de <b>{o.time}</b> ({dayLabel(o.date).toLowerCase()}) sera distribuée maintenant et comptée comme prise.
            </p>
            {occBody(o)}
          </>
        ),
        ok: 'Distribuer maintenant',
        onOk: () => startDispense({ key: o.key }, o.qty),
      }),

    /** Sauter une prise (« Annuler » reporte le rappel de 5 min). */
    skip: (o) =>
      confirm({
        title: `Sauter la prise de ${o.time} ?`,
        body: 'Elle sera notée « sautée » dans l’historique et aucun rappel ne sera plus affiché.',
        ok: 'Sauter la prise',
        onOk: () => call(() => api.skip(o.key), 'Prise sautée'),
        onCancel: () => snooze(o.key, 5),
      }),

    openOcc: (o) => openModal(<OccurrenceDetails occ={o} />),
    editOcc: (o) => openModal(<EventEditor occ={o} />),
    newEvent: (preset = {}) => openModal(<EventEditor preset={preset} />),

    deleteOcc: (o) =>
      o.rec
        ? openModal(<ScopeDialog kind="delete" occ={o} />)
        : confirm({
            title: 'Supprimer cette prise ?',
            body: `${o.time} · ${dayLabel(o.date)}`,
            ok: 'Supprimer',
            danger: true,
            onOk: () => call(() => api.deleteOccurrence(o.key, 'all'), 'Prise supprimée'),
          }),

    /** Distribution manuelle (onDone : remise à zéro des compteurs après confirmation). */
    manualDispense: (qty, onDone) => {
      const q = effQty(qty, reservoirs);
      if (!q.some((n) => n > 0)) return toast('Choisis au moins une pilule');
      confirm({
        title: 'Lancer la distribution ?',
        body: (
          <>
            <Chips qty={q} reservoirs={reservoirs} />
            <StockWarn qty={q} reservoirs={reservoirs} />
          </>
        ),
        ok: 'Distribuer',
        onOk: () => {
          startDispense({ qty: q }, q);
          onDone?.();
        },
      });
    },

    openSettings: () => openModal(<SettingsModal />),
    editReservoir: (i) => openModal(<ReservoirEditor index={i} />),
    saveReservoir: (i, patch, msg) => call(() => api.saveReservoir(i, patch), msg),
    saveSettings: (patch) => call(() => api.saveSettings(patch)),
  };
}
