// Indicateur de liaison dans l'en-tête : connexion au serveur, puis état de l'ESP32.

import { useData } from '../state/data.jsx';

export function LinkPill({ onClick }) {
  const { link, device } = useData();
  // [classe, texte complet, texte court (téléphone)]
  let cls, label, short;
  if (link !== 'open') {
    [cls, label, short] = link === 'connecting' ? ['connecting', 'Connexion…', 'Connexion…'] : ['offline', 'Serveur injoignable', 'Serveur ✕'];
  } else if (device?.mode === 'sim') {
    [cls, label, short] = ['sim', 'ESP32 simulé', 'Simulé'];
  } else if (device?.connected) {
    [cls, label, short] = ['online', 'ESP32 connecté', 'En ligne'];
  } else {
    [cls, label, short] = ['offline', 'ESP32 hors ligne', 'Hors ligne'];
  }
  return (
    <button className={`link-pill ${cls}`} onClick={onClick} title={label}>
      <i />
      <span className="long">{label}</span>
      <span className="short">{short}</span>
    </button>
  );
}
