// Données de l'application, tenues à jour par le serveur.
//
// Le backend est la source de vérité : on charge GET /api/state, puis on écoute /ws/app.
// À chaque 'data.changed' (venant de cet onglet, d'un autre onglet ou du téléphone),
// on recharge et on incrémente `version` : les écrans qui affichent des prises les rechargent aussi.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { connectAppSocket } from '../api/socket.js';
import { useUi } from './ui.jsx';

const DataCtx = createContext(null);
export const useData = () => useContext(DataCtx);

const SERIAL_MAX = 300;

export function DataProvider({ children }) {
  const { toast } = useUi();
  const [state, setState] = useState(null); // { reservoirs, settings, series, snooze, device, dispense }
  const [error, setError] = useState(null);
  const [version, setVersion] = useState(0);
  const [link, setLink] = useState('connecting'); // connexion au serveur : connecting | open | closed
  const [device, setDevice] = useState(null); // { mode, connected }
  const [serial, setSerial] = useState([]); // journal série [{ t, dir, txt }]
  const [dispense, setDispense] = useState(null); // distribution affichée (en cours ou terminée)
  const listeners = useRef(new Set());
  const timer = useRef(null);

  const load = useCallback(async () => {
    try {
      const s = await api.state();
      setState(s);
      setDevice(s.device);
      setError(null);
      setVersion((v) => v + 1);
      // Distribution en cours (ex. lancée depuis un autre appareil pendant qu'on était déconnecté)
      if (s.dispense) setDispense((d) => (d && d.id === s.dispense.id && d.phase !== 'run' ? d : s.dispense));
    } catch (e) {
      setError(e.message);
    }
  }, []);

  /** Recharge bientôt (plusieurs demandes rapprochées = un seul rechargement). */
  const refresh = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(load, 80);
  }, [load]);

  useEffect(() => {
    load();
    const close = connectAppSocket({
      onStatus: (s) => {
        setLink(s);
        if (s === 'open') refresh(); // reconnexion : on a pu rater des événements
      },
      onEvent: (ev) => {
        const p = ev.payload;
        switch (ev.type) {
          case 'device.state':
            setDevice(p);
            break;
          case 'serial':
            setSerial((prev) => (p.backlog ? p.lines : [...prev, ...p.lines]).slice(-SERIAL_MAX));
            break;
          case 'dispense.update':
            setDispense(p);
            break;
          case 'dispense.end':
            setDispense(p);
            if (p.low?.length) setTimeout(() => toast('Stock bas : ' + p.low.join(', ')), 400);
            break;
          case 'data.changed':
            refresh();
            break;

        }
        listeners.current.forEach((fn) => fn(ev));
      },
    });
    return () => {
      close();
      clearTimeout(timer.current);
    };
  }, [load, refresh, toast]);

  /** S'abonner aux événements du serveur (ex. 'reminder'). Renvoie la fonction de désabonnement. */
  const onEvent = useCallback((fn) => {
    listeners.current.add(fn);
    return () => listeners.current.delete(fn);
  }, []);

  const value = useMemo(
    () => ({
      state,
      error,
      version,
      link,
      device,
      serial,
      clearSerial: () => setSerial([]),
      dispense,
      setDispense,
      refresh,
      onEvent,
    }),
    [state, error, version, link, device, serial, dispense, refresh, onEvent],
  );
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}
