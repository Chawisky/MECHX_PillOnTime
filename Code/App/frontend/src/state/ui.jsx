// Interface : fenêtre (modale) ouverte et petits messages (toasts).
//
//   const { openModal, closeModal, confirm, toast } = useUi();
//   openModal(<MaFenetre />, { locked, onClose })   une seule fenêtre à la fois, comme le prototype
//   closeModal()        ferme (sauf si verrouillée) et appelle onClose  (Échap, clic sur le fond, ✕)
//   closeModal(true)    ferme toujours, SANS appeler onClose            (bouton qui a fait l'action)
//
// UiProvider ne fait que garder l'état. L'affichage se fait dans <UiLayer />, placé dans App :
// ainsi les fenêtres ont accès à toutes les données (un composant lit les contextes de
// l'endroit où il est AFFICHÉ, pas de l'endroit où il a été créé).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ModalFrame } from '../components/Modal.jsx';
import { ConfirmModal } from '../modals/ConfirmModal.jsx';

const UiCtx = createContext(null);
export const useUi = () => useContext(UiCtx);

export function UiProvider({ children }) {
  const [modal, setModalState] = useState(null);
  const modalRef = useRef(null); // valeur à jour, lisible depuis les callbacks
  const [toasts, setToasts] = useState([]);

  const setModal = (m) => {
    modalRef.current = m;
    setModalState(m);
  };

  const openModal = useCallback((node, { locked = false, onClose = null, wide = false } = {}) => {
    setModal({ node, locked, onClose, wide, id: Math.random() });
  }, []);

  const closeModal = useCallback((force = false) => {
    const m = modalRef.current;
    if (!m || (m.locked && !force)) return;
    setModal(null);
    if (m.onClose && !force) m.onClose();
  }, []);

  const isModalOpen = useCallback(() => !!modalRef.current, []);

  const toast = useCallback((msg) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  /** Fenêtre de confirmation (Annuler / OK). onCancel est appelé si on ferme sans confirmer. */
  const confirm = useCallback(
    ({ title, body, ok = 'Confirmer', danger = false, onOk, onCancel }) =>
      openModal(<ConfirmModal title={title} body={body} ok={ok} danger={danger} onOk={onOk} />, { onClose: onCancel }),
    [openModal],
  );

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [closeModal]);

  const value = useMemo(
    () => ({ modal, toasts, openModal, closeModal, isModalOpen, confirm, toast }),
    [modal, toasts, openModal, closeModal, isModalOpen, confirm, toast],
  );
  return <UiCtx.Provider value={value}>{children}</UiCtx.Provider>;
}

/** Affiche la fenêtre ouverte, une éventuelle surcouche (distribution) et les toasts. */
export function UiLayer({ overlay }) {
  const { modal, toasts, closeModal } = useUi();
  return (
    <>
      <div id="modal-root">
        {modal && (
          <ModalFrame key={modal.id} wide={modal.wide} onBackdrop={() => closeModal()}>
            {modal.node}
          </ModalFrame>
        )}
        {overlay}
      </div>
      <div id="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id}>
            {t.msg}
          </div>
        ))}
      </div>
    </>
  );
}
