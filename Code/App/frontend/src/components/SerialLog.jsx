// Journal série (comme le moniteur série) : messages échangés entre le serveur et l'ESP32.
// Affiché si le réglage « Afficher le journal série » est coché.

import { useLayoutEffect, useRef } from 'react';
import { useData } from '../state/data.jsx';
import { useLocalPref } from '../state/hooks.js';
import { pad } from '../format.js';
import { Icon } from './Icon.jsx';

const CLS = { out: 'o', in: 'i', sys: 's' };
const WHO = { out: 'App   → ', in: 'ESP32 ← ', sys: '· ' };

export function SerialLog() {
  const { state, serial, clearSerial, device } = useData();
  const [open, setOpen] = useLocalPref('serialOpen', false);
  const logRef = useRef(null);

  useLayoutEffect(() => {
    if (open && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [open, serial]);

  if (!state.settings.serial) return null;

  return (
    <div className="serial">
      <div className={`serial-panel${open ? '' : ' hide'}`}>
        <div className="serial-head">
          Journal série <small>{device?.mode === 'sim' ? '· simulé' : '· WebSocket'}</small>
          <span className="grow" />
          <button onClick={clearSerial}>Effacer</button>
          <button onClick={() => setOpen(false)} aria-label="Fermer">
            ✕
          </button>
        </div>
        <pre id="serial-log" ref={logRef}>
          {serial.length ? (
            serial.map((l, k) => {
              const t = new Date(l.t);
              return (
                <span key={k}>
                  <span className="t">{`${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`}</span>
                  {'  '}
                  <span className={CLS[l.dir]}>{WHO[l.dir]}</span>
                  <span className={CLS[l.dir]}>{l.txt}</span>
                  {k < serial.length - 1 ? '\n' : ''}
                </span>
              );
            })
          ) : (
            <span className="s">En attente de messages…</span>
          )}
        </pre>
      </div>
      <button className="serial-toggle" onClick={() => setOpen(!open)}>
        <Icon name="term" cls="sm" />
        <span className="lbl">Journal série</span>
        <span className="n">{serial.length}</span>
      </button>
    </div>
  );
}
