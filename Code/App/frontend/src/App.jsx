// Squelette de l'application : navigation par hash (#home, #agenda…), barre latérale,
// barre du haut (horloge, liaison, réglages), barre d'onglets sur mobile.

import { useEffect, useState } from 'react';
import { ds, startDay, addDays } from '@distributeur/shared';
import { useData } from './state/data.jsx';
import { UiLayer } from './state/ui.jsx';
import { useNow, useOccurrences } from './state/hooks.js';
import { useActions } from './state/actions.jsx';
import { cap, fmtLong, pad } from './format.js';
import { Icon } from './components/Icon.jsx';
import { LinkPill } from './components/LinkPill.jsx';
import { SerialLog } from './components/SerialLog.jsx';
import { ReminderWatcher } from './components/ReminderWatcher.jsx';
import { DispenseOverlay } from './modals/DispenseModal.jsx';
import { Home } from './views/Home.jsx';
import { Agenda } from './views/Agenda.jsx';
import { Manual } from './views/Manual.jsx';
import { Stock } from './views/Stock.jsx';
import { History } from './views/History.jsx';

const ROUTES = {
  home: ['Accueil', 'home'],
  agenda: ['Agenda', 'cal'],
  manual: ['Distribuer', 'pill'],
  stock: ['Réservoirs', 'box'],
  history: ['Historique', 'history'],
};

function useRoute() {
  const read = () => (ROUTES[location.hash.slice(1)] ? location.hash.slice(1) : 'home');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const onHash = () => {
      setRoute(read());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return route;
}

function NavLinks({ route, dueCount }) {
  return Object.entries(ROUTES).map(([k, [label, icon]]) => (
    <a key={k} href={'#' + k} className={route === k ? 'active' : ''}>
      <Icon name={icon} />
      <span>{label}</span>
      {k === 'home' && dueCount > 0 && <span className="pip" />}
    </a>
  ));
}

export default function App() {
  const route = useRoute();
  const { state, error } = useData();
  const actions = useActions();
  const now = useNow(1000);
  const nowStatus = Math.floor(now / 5000) * 5000; // statuts recalculés toutes les 5 s

  // Prises d'hier à J+62 : accueil, pastille de navigation, titre de l'onglet, réservoirs.
  const t0 = startDay(new Date(now));
  const occs = useOccurrences(ds(addDays(t0, -1)), ds(addDays(t0, 62)), nowStatus);
  const dueCount = occs ? occs.filter((o) => o.status === 'due').length : 0;

  useEffect(() => {
    document.title = (dueCount ? `(${dueCount}) ` : '') + 'Pill on time';
  }, [dueCount]);

  const d = new Date(now);
  const views = {
    home: () => <Home occs={occs} now={now} />,
    agenda: () => <Agenda now={nowStatus} />,
    manual: () => <Manual />,
    stock: () => <Stock occs={occs} now={now} />,
    history: () => <History now={now} />,
  };

  return (
    <>
      <div id="app">
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-mark">
              <Icon name="pill" />
            </div>
            <div>
              Distributeur<small>de pilules</small>
            </div>
          </div>
          <nav className="nav">
            <NavLinks route={route} dueCount={dueCount} />
          </nav>
          <div className="side-foot">Liaison série 9600 bauds · protocole CMD/ACK/PROG/DONE</div>
        </aside>
        <div className="main">
          <header className="topbar">
            <div className="brand-mark mbrand">
              <Icon name="pill" />
            </div>
            <div className="clock">
              <b>
                {pad(d.getHours())}:{pad(d.getMinutes())}
              </b>
              <span>{cap(fmtLong(d))}</span>
            </div>
            <LinkPill onClick={actions.openSettings} />
            <button className="icon-btn" aria-label="Réglages" onClick={actions.openSettings}>
              <Icon name="gear" />
            </button>
          </header>
          <main id="view">
            {state ? (
              views[route]()
            ) : (
              <div className="card empty" style={{ marginTop: 20 }}>
                {error ? (
                  <>
                    <b>{error}</b>
                    <br />
                    Lance le serveur avec <code>npm run dev</code> à la racine du projet.
                  </>
                ) : (
                  'Chargement…'
                )}
              </div>
            )}
          </main>
        </div>
        <nav className="tabbar">
          <NavLinks route={route} dueCount={dueCount} />
        </nav>
      </div>
      {state && <SerialLog />}
      {state && <ReminderWatcher />}
      <UiLayer overlay={state && <DispenseOverlay />} />
    </>
  );
}
