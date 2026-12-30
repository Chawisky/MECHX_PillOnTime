// Journal série : garde les 300 derniers messages échangés avec le distributeur
// (comme le moniteur série) et les diffuse aux navigateurs (événement 'serial').

const MAX_LINES = 300;

export function createSerialLog({ device, events, now = Date.now }) {
  const lines = [];
  device.on('serial', ({ dir, txt }) => {
    const entry = { t: now(), dir, txt };
    lines.push(entry);
    if (lines.length > MAX_LINES) lines.shift();
    events.publish('serial', { lines: [entry] });
  });
  return {
    /** Copie des derniers messages (envoyée à un navigateur qui se connecte). */
    recent: () => lines.slice(),
  };
}
