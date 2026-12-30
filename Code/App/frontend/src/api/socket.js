// Connexion WebSocket /ws/app avec reconnexion automatique.
// Chaque message reçu est un événement JSON { type, payload }.

/**
 * @param {object} handlers
 * @param {(ev: {type: string, payload: any}) => void} handlers.onEvent
 * @param {(status: 'connecting'|'open'|'closed') => void} handlers.onStatus
 * @returns {() => void} fonction pour fermer définitivement
 */
export function connectAppSocket({ onEvent, onStatus }) {
  let ws = null;
  let retry = null;
  let delay = 1000;
  let stopped = false;

  function open() {
    onStatus('connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws/app`);
    // onmessage est branché avant l'ouverture : on ne rate pas l'état initial envoyé par le serveur.
    ws.onmessage = (m) => {
      try {
        onEvent(JSON.parse(m.data));
      } catch {
        /* message illisible : ignoré */
      }
    };
    ws.onopen = () => {
      delay = 1000;
      onStatus('open');
    };
    ws.onclose = () => {
      if (stopped) return;
      onStatus('closed');
      retry = setTimeout(open, delay);
      delay = Math.min(delay * 2, 10000); // 1 s, 2 s, 4 s… jusqu'à 10 s
    };
  }

  open();
  return () => {
    stopped = true;
    clearTimeout(retry);
    if (ws) ws.close();
  };
}
