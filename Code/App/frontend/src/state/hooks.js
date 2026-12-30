// Petits « hooks » React réutilisables.

import { useEffect, useMemo, useState } from 'react';
import { occurrenceStatus } from '@distributeur/shared';
import { api } from '../api/client.js';
import { useData } from './data.jsx';

/** L'heure actuelle (ms), mise à jour toutes les `ms` millisecondes. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * Occurrences de [from, to[ ('AAAA-MM-JJ'), rechargées à chaque changement de données.
 * Le statut est recalculé localement à l'instant `now` : une prise passe de « à venir »
 * à « à prendre » à la bonne minute, sans redemander au serveur.
 */
export function useOccurrences(from, to, now) {
  const { version, state } = useData();
  const [list, setList] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .occurrences(from, to)
      .then((l) => !cancelled && setList(l))
      .catch(() => {}); // l'erreur de connexion est déjà signalée dans l'en-tête
    return () => {
      cancelled = true;
    };
  }, [from, to, version]);

  const windowMin = state?.settings.window ?? 60;
  return useMemo(() => list && list.map((o) => ({ ...o, status: occurrenceStatus(o, o.record, now, windowMin) })), [list, now, windowMin]);
}

/** Préférence d'affichage gardée dans le navigateur (vue de l'agenda, journal ouvert…). */
export function useLocalPref(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const v = localStorage.getItem('distributeur.' + key);
      return v === null ? initial : JSON.parse(v);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('distributeur.' + key, JSON.stringify(value));
    } catch {
      /* stockage indisponible : tant pis */
    }
  }, [key, value]);
  return [value, setValue];
}
