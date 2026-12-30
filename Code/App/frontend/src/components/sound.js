// Son du rappel : trois bips (repris du prototype).
// Les navigateurs n'autorisent le son qu'après une action de l'utilisateur :
// on prépare l'AudioContext au premier clic/toucher.

let AC = null;

document.addEventListener(
  'pointerdown',
  () => {
    try {
      if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
      else if (AC.state === 'suspended') AC.resume();
    } catch {
      /* pas de son disponible */
    }
  },
  { passive: true },
);

export function beep() {
  if (!AC) return;
  const t = AC.currentTime;
  [0, 0.28, 0.56].forEach((d, k) => {
    const o = AC.createOscillator();
    const g = AC.createGain();
    o.type = 'sine';
    o.frequency.value = k === 2 ? 988 : 784;
    g.gain.setValueAtTime(0.0001, t + d);
    g.gain.exponentialRampToValueAtTime(0.18, t + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.24);
    o.connect(g).connect(AC.destination);
    o.start(t + d);
    o.stop(t + d + 0.26);
  });
}
