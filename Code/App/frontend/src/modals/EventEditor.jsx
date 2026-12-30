// Éditeur de prise : création ou modification. Port de openEditor() / readEditor().
// Pour une prise répétée, l'enregistrement passe par le choix de la portée (ScopeDialog).

import { useState } from 'react';
import { ds, pd, addDays, wd, clamp, clone, makeRep, QTE_MAX, LETTRES } from '@distributeur/shared';
import { api } from '../api/client.js';
import { useData } from '../state/data.jsx';
import { useUi } from '../state/ui.jsx';
import { useActions } from '../state/actions.jsx';
import { JOURS, JOURS_1, pad } from '../format.js';
import { ModalHead } from '../components/Modal.jsx';
import { Dot, Stepper } from '../components/bits.jsx';
import { ScopeDialog } from './ScopeDialog.jsx';

/** Prochain quart d'heure ('HH:MM'). */
function nextQuarter() {
  const d = new Date();
  const m = (Math.ceil((d.getHours() * 60 + d.getMinutes() + 1) / 15) * 15) % 1440;
  return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
}

export function EventEditor({ occ = null, preset = {} }) {
  const { state } = useData();
  const { closeModal, openModal, toast } = useUi();
  const a = useActions();
  const R = state.reservoirs;
  const series = occ && state.series.find((s) => s.id === occ.sid);

  const [f, setF] = useState(() => {
    const date = occ ? occ.date : preset.date || ds(new Date());
    const firstActive = Math.max(0, R.findIndex((r) => r.active));
    const rep = series ? clone(series.rep) : makeRep('none', { days: [wd(pd(date))] });
    if (!rep.days.length) rep.days = [wd(pd(date))];
    return {
      date,
      time: occ ? occ.time : preset.time || nextQuarter(),
      qty: occ ? occ.qty.slice() : [0, 1, 2].map((i) => (i === firstActive ? 1 : 0)),
      rep,
      until: rep.until || ds(addDays(pd(date), 30)),
      note: series?.note || '',
    };
  });
  const set = (patch) => setF((v) => ({ ...v, ...patch }));
  const setRep = (patch) => setF((v) => ({ ...v, rep: { ...v.rep, ...patch } }));
  const type = f.rep.type;

  async function save() {
    if (!f.date || !f.time) return toast('Indique une date et une heure');
    const qty = [0, 1, 2].map((i) => (R[i].active ? f.qty[i] : 0));
    if (!qty.some((n) => n > 0)) return toast('Ajoute au moins une pilule');
    const rep = makeRep(type, {
      n: clamp(parseInt(f.rep.n, 10) || 2, 2, 60),
      days: f.rep.days.slice().sort((x, y) => x - y),
      end: type === 'none' ? 'never' : f.rep.end,
      until: f.until,
      count: clamp(parseInt(f.rep.count, 10) || 1, 1, 999),
    });
    if (type === 'weekly' && !rep.days.length) return toast('Choisis au moins un jour');
    if (rep.end === 'date' && (!rep.until || rep.until < f.date)) return toast('La date de fin doit être après le début');
    const d = { date: f.date, time: f.time, qty, rep, note: f.note.trim() };

    if (occ && occ.rec) return openModal(<ScopeDialog kind="edit" occ={occ} data={d} />);
    const ok = occ
      ? await a.call(() => api.editOccurrence(occ.key, 'all', d), 'Prise enregistrée')
      : await a.call(() => api.createSeries(d), 'Prise enregistrée');
    if (ok) closeModal(true);
  }

  const opt = (v, l) => (
    <option value={v} key={v}>
      {l}
    </option>
  );

  return (
    <>
      <ModalHead title={occ ? 'Modifier la prise' : 'Nouvelle prise'} />
      <div className="mb">
        <div className="row2">
          <label className="field">
            <span>Date</span>
            <input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} />
          </label>
          <label className="field">
            <span>Heure</span>
            <input type="time" step="300" value={f.time} onChange={(e) => set({ time: e.target.value })} />
          </label>
        </div>

        <div className="field">
          <span>Pilules (max {QTE_MAX} par réservoir)</span>
          <div className="qty-list">
            {R.some((r) => r.active) ? (
              R.map((r, i) =>
                r.active ? (
                  <div className="qty-row" key={i}>
                    <Dot color={r.color} />
                    <span className="qn">
                      {r.name}
                      <br />
                      <span className="qs">
                        Réservoir {LETTRES[i]} · stock {r.stock}
                      </span>
                    </span>
                    <Stepper value={f.qty[i]} max={QTE_MAX} onChange={(v) => set({ qty: f.qty.map((x, k) => (k === i ? v : x)) })} />
                  </div>
                ) : null,
              )
            ) : (
              <div className="muted">Aucun réservoir actif.</div>
            )}
          </div>
        </div>

        <label className="field">
          <span>Répétition</span>
          <select value={type} onChange={(e) => setRep({ type: e.target.value })}>
            {opt('none', 'Ne se répète pas')}
            {opt('daily', 'Tous les jours')}
            {opt('interval', 'Tous les X jours')}
            {opt('weekly', 'Certains jours de la semaine')}
          </select>
        </label>

        {type === 'interval' && (
          <div className="field">
            <span>Intervalle</span>
            <div className="inline">
              Tous les <input type="number" min="2" max="60" value={f.rep.n} onChange={(e) => setRep({ n: e.target.value })} /> jours
            </div>
          </div>
        )}

        {type === 'weekly' && (
          <div className="field">
            <span>Jours</span>
            <div className="days">
              {JOURS_1.map((j, i) => {
                const on = f.rep.days.includes(i);
                return (
                  <button
                    type="button"
                    key={i}
                    aria-pressed={on}
                    aria-label={JOURS[i]}
                    onClick={() => setRep({ days: on ? f.rep.days.filter((x) => x !== i) : [...f.rep.days, i] })}
                  >
                    {j}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {type !== 'none' && (
          <div className="field">
            <span>Fin de la répétition</span>
            <div className="inline">
              <select style={{ width: 'auto' }} value={f.rep.end} onChange={(e) => setRep({ end: e.target.value })}>
                {opt('never', 'Jamais')}
                {opt('date', 'Le…')}
                {opt('count', 'Après…')}
              </select>
              {f.rep.end === 'date' && <input type="date" value={f.until} onChange={(e) => set({ until: e.target.value })} />}
              {f.rep.end === 'count' && (
                <span className="inline">
                  <input type="number" min="1" max="999" value={f.rep.count} onChange={(e) => setRep({ count: e.target.value })} /> prises
                </span>
              )}
            </div>
          </div>
        )}

        <label className="field">
          <span>Note (facultatif)</span>
          <input type="text" maxLength={80} placeholder="ex. pendant le repas" value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </label>
      </div>
      <div className="mf">
        {occ && (
          <button className="btn danger-ghost" onClick={() => a.deleteOcc(occ)}>
            Supprimer
          </button>
        )}
        <span className="grow" />
        <button className="btn ghost" onClick={() => closeModal()}>
          Annuler
        </button>
        <button className="btn primary" onClick={save}>
          Enregistrer
        </button>
      </div>
    </>
  );
}
