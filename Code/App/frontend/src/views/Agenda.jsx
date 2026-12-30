// Agenda : vues jour / semaine / mois. Port de viewAgenda(), gridHTML(), monthHTML().
// Cliquer sur un créneau vide crée une prise à ce quart d'heure.

import { useLayoutEffect, useRef, useState } from 'react';
import { ds, pd, startDay, addDays, startOfWeek, wd, clamp } from '@distributeur/shared';
import { useData } from '../state/data.jsx';
import { useActions } from '../state/actions.jsx';
import { useLocalPref, useOccurrences } from '../state/hooks.js';
import { cap, fmtLong, fmtShort, JOURS, pad, qtyText, occColor } from '../format.js';
import { Icon } from '../components/Icon.jsx';
import { Dots } from '../components/bits.jsx';

const HOUR = 48; // hauteur d'une heure (px), comme --H dans le CSS
const EV_H = 44; // hauteur d'un événement
const EV_MIN = (EV_H / HOUR) * 60; // durée "visuelle" d'un événement, en minutes

// Gardés entre deux visites de l'agenda (comme l'objet CAL du prototype)
let savedDate = null;
let savedScroll = null;

/** Place les événements qui se chevauchent côte à côte (colonnes "lanes"). */
function layoutDay(evs) {
  let cluster = [];
  let end = -1;
  const flush = () => {
    const lanes = [];
    for (const e of cluster) {
      let l = lanes.findIndex((x) => x <= e.m);
      if (l < 0) {
        l = lanes.length;
        lanes.push(0);
      }
      lanes[l] = e.m + EV_MIN;
      e.lane = l;
    }
    cluster.forEach((e) => (e.lanes = lanes.length));
    cluster = [];
  };
  for (const e of evs) {
    if (e.m >= end && cluster.length) flush();
    cluster.push(e);
    end = Math.max(end, e.m + EV_MIN);
  }
  if (cluster.length) flush();
  return evs;
}

const minutesOf = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

export function Agenda({ now }) {
  const { state } = useData();
  const a = useActions();
  const R = state.reservoirs;
  const [view, setViewPref] = useLocalPref('agendaView', window.innerWidth < 860 ? 'day' : 'week');
  const [date, setDateState] = useState(() => savedDate ?? startDay(new Date()));
  const setDate = (d) => {
    savedDate = d;
    setDateState(d);
  };
  const setView = (v) => {
    savedScroll = null;
    setViewPref(v);
  };

  const today = startDay(new Date(now));
  let start;
  let n;
  let title;
  if (view === 'month') {
    const first = new Date(date.getFullYear(), date.getMonth(), 1);
    start = startOfWeek(first);
    n = 42;
    title = cap(date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }));
  } else if (view === 'week') {
    start = startOfWeek(date);
    n = 7;
    const e = addDays(start, 6);
    title = `${fmtShort(start)} – ${fmtShort(e)} ${e.getFullYear()}`;
  } else {
    start = date;
    n = 1;
    title = cap(fmtLong(date)) + (date.getFullYear() !== today.getFullYear() ? ' ' + date.getFullYear() : '');
  }
  const occs = useOccurrences(ds(start), ds(addDays(start, n)), now) ?? [];

  const move = (d) => {
    savedScroll = null;
    if (view === 'month') setDate(new Date(date.getFullYear(), date.getMonth() + d, 1));
    else setDate(addDays(date, d * (view === 'week' ? 7 : 1)));
  };
  const gotoDay = (key) => {
    savedScroll = null;
    setDate(pd(key));
    setViewPref('day');
  };
  const seg = (k, l) => (
    <button aria-pressed={view === k} onClick={() => setView(k)}>
      {l}
    </button>
  );

  return (
    <>
      <div className="page-head">
        <div className="grow">
          <h1>Agenda</h1>
        </div>
        <button className="btn primary" onClick={() => a.newEvent({ date: ds(date < today ? today : date) })}>
          <Icon name="plus" />
          Nouvelle prise
        </button>
      </div>
      <div className="cal-bar">
        <div className="cal-nav">
          <button className="icon-btn bordered" aria-label="Précédent" onClick={() => move(-1)}>
            <Icon name="left" />
          </button>
          <button className="icon-btn bordered" aria-label="Suivant" onClick={() => move(1)}>
            <Icon name="right" />
          </button>
          <button
            className="btn sm ghost"
            onClick={() => {
              savedScroll = null;
              setDate(startDay(new Date()));
            }}
          >
            Aujourd’hui
          </button>
        </div>
        <div className="cal-title">{title}</div>
        <div className="seg">
          {seg('day', 'Jour')}
          {seg('week', 'Semaine')}
          {seg('month', 'Mois')}
        </div>
      </div>

      {view === 'month' ? (
        <MonthGrid start={start} month={date.getMonth()} occs={occs} today={ds(today)} R={R} onDay={gotoDay} />
      ) : (
        <TimeGrid
          start={start}
          n={n}
          occs={occs}
          now={now}
          R={R}
          focusToday={ds(date) === ds(today)}
          onDay={gotoDay}
          onOpen={a.openOcc}
          onSlot={(date, time) => a.newEvent({ date, time })}
        />
      )}

      <div className="legend">
        <span>
          <i className="lg-box" />À venir
        </span>
        <span>
          <i className="lg-box due" />À prendre
        </span>
        <span>
          <i className="lg-box taken" />
          Prise / passée
        </span>
        <span>
          <i className="lg-box missed" />
          Manquée
        </span>
        <span className="muted">Clique sur un créneau vide pour ajouter une prise.</span>
      </div>
    </>
  );
}

/** Grille horaire (1 jour ou 7 jours). */
function TimeGrid({ start, n, occs, now, R, focusToday, onDay, onOpen, onSlot }) {
  const bodyRef = useRef(null);
  const todayKey = ds(new Date(now));
  const startKey = ds(start);

  // Position de défaut : 2 h avant maintenant (aujourd'hui) ou 7:00 ; sinon on garde le défilement.
  useLayoutEffect(() => {
    const b = bodyRef.current;
    if (!b) return;
    b.scrollTop = savedScroll ?? Math.max(0, focusToday ? new Date().getHours() - 2 : 7) * HOUR;
  }, [startKey, n]); // eslint-disable-line react-hooks/exhaustive-deps

  const nowDate = new Date(now);
  const nowTop = ((nowDate.getHours() * 60 + nowDate.getMinutes()) / 60) * HOUR;

  const days = [];
  for (let k = 0; k < n; k++) {
    const d = addDays(start, k);
    const key = ds(d);
    const evs = layoutDay(occs.filter((o) => o.date === key).map((o) => ({ o, m: minutesOf(o.time) })));
    days.push({ d, key, evs });
  }

  const hours = [];
  for (let h = 1; h < 24; h++)
    hours.push(
      <div key={h} className="tg-h" style={{ top: h * HOUR }}>
        {pad(h)}:00
      </div>,
    );

  return (
    <div className="tg" data-cols={n} style={{ '--cols': n }}>
      <div className="tg-head">
        <div />
        {days.map(({ d, key }) => (
          <button key={key} className={`tg-day ${key === todayKey ? 'today' : ''}`} onClick={() => onDay(key)}>
            {JOURS[wd(d)]}
            <b>{d.getDate()}</b>
          </button>
        ))}
      </div>
      <div className="tg-body" ref={bodyRef} onScroll={(e) => (savedScroll = e.currentTarget.scrollTop)}>
        <div className="tg-inner">
          <div className="tg-hours">{hours}</div>
          <div className="tg-cols">
            {days.map(({ key, evs }) => (
              <div
                key={key}
                className={`tg-col ${key === todayKey ? 'today' : ''}`}
                onClick={(e) => {
                  if (e.target !== e.currentTarget) return; // clic sur un événement
                  const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                  const m = clamp(Math.floor(((y / HOUR) * 60) / 15) * 15, 0, 1425);
                  onSlot(key, pad(Math.floor(m / 60)) + ':' + pad(m % 60));
                }}
              >
                {evs.map(({ o, m, lane, lanes }) => (
                  <button
                    key={o.key}
                    className={`ev st-${o.status}`}
                    title={`${o.time} · ${qtyText(o.qty, R)}`}
                    onClick={() => onOpen(o)}
                    style={{
                      '--c': occColor(o, R),
                      top: Math.min((m / 60) * HOUR, 24 * HOUR - EV_H),
                      left: `calc(${(lane / lanes) * 100}% + 2px)`,
                      width: `calc(${100 / lanes}% - 4px)`,
                    }}
                  >
                    <b>
                      {o.time}
                      {o.status === 'taken' && <Icon name="check" cls="sm" />}
                    </b>
                    <span className="ev-dots">
                      <Dots qty={o.qty} reservoirs={R} />
                    </span>
                    <span className="ev-txt">{qtyText(o.qty, R)}</span>
                  </button>
                ))}
                {key === todayKey && <div className="now-line" style={{ top: nowTop }} />}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Grille du mois (6 semaines). */
function MonthGrid({ start, month, occs, today, R, onDay }) {
  const cells = [];
  for (let k = 0; k < 42; k++) {
    const d = addDays(start, k);
    const key = ds(d);
    const day = occs.filter((o) => o.date === key);
    cells.push(
      <button key={key} className={`mg-cell ${d.getMonth() !== month ? 'other' : ''} ${key === today ? 'today' : ''}`} onClick={() => onDay(key)}>
        <span className="mg-num">{d.getDate()}</span>
        <span className="mg-evs">
          {day.slice(0, 3).map((o) => (
            <span key={o.key} className={`mg-ev st-${o.status}`}>
              <span className="dots">
                <Dots qty={o.qty} reservoirs={R} />
              </span>
              <span className="t">{o.time}</span>
            </span>
          ))}
          {day.length > 3 && <span className="mg-more">+{day.length - 3} autre(s)</span>}
        </span>
      </button>,
    );
  }
  return (
    <div className="mg">
      <div className="mg-head">
        {JOURS.map((j) => (
          <div key={j}>{j}</div>
        ))}
      </div>
      <div className="mg-grid">{cells}</div>
    </div>
  );
}
