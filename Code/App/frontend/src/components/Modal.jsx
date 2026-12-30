// Éléments communs des fenêtres (modales).

import { useUi } from '../state/ui.jsx';
import { Icon } from './Icon.jsx';

/** En-tête de fenêtre : titre + bouton fermer. */
export function ModalHead({ title, children }) {
  const { closeModal } = useUi();
  return (
    <header className="mh">
      {children}
      <h2>{title}</h2>
      <button className="icon-btn" aria-label="Fermer" onClick={() => closeModal()}>
        <Icon name="x" />
      </button>
    </header>
  );
}

/** Fond grisé + boîte. Un clic sur le fond appelle onBackdrop. */
export function ModalFrame({ children, onBackdrop, wide = false }) {
  return (
    <div
      className="backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onBackdrop?.();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" style={wide ? { width: 'min(600px,100%)' } : undefined}>
        {children}
      </div>
    </div>
  );
}
