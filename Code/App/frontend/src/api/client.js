// Client de l'API REST du backend. Toutes les erreurs deviennent des ApiError
// avec le message en français renvoyé par le serveur ({ error }).

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(method, url, body) {
  let res;
  try {
    res = await fetch('/api' + url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Serveur injoignable. Vérifie que le backend est démarré.');
  }
  const data = await res.json().catch(() => ({}));
  // Session expirée (serveur protégé par mot de passe) : on recharge, l'écran de connexion s'affiche
  if (res.status === 401 && data.auth) location.reload();
  if (!res.ok) throw new ApiError(res.status, data.error || `Erreur ${res.status}`);
  return data;
}

const k = (key) => encodeURIComponent(key);

export const api = {
  auth: () => request('GET', '/auth'),
  login: (password) => request('POST', '/login', { password }),
  logout: () => request('POST', '/logout'),
  state: () => request('GET', '/state'),
  occurrences: (from, to) => request('GET', `/occurrences?from=${from}&to=${to}`),
  createSeries: (data) => request('POST', '/series', data),
  editOccurrence: (key, scope, data) => request('PATCH', `/occurrences/${k(key)}`, { scope, data }),
  deleteOccurrence: (key, scope) => request('DELETE', `/occurrences/${k(key)}` + (scope ? `?scope=${scope}` : '')),
  skip: (key) => request('POST', `/occurrences/${k(key)}/skip`),
  snooze: (key, minutes = 10) => request('POST', `/occurrences/${k(key)}/snooze`, { minutes }),
  saveReservoir: (index, patch) => request('PUT', `/reservoirs/${index}`, patch),
  saveSettings: (patch) => request('PUT', '/settings', patch),
  history: (limit = 2000) => request('GET', `/history?limit=${limit}`),
  clearHistory: () => request('DELETE', '/history'),
  reset: () => request('POST', '/reset'),
  dispense: (body) => request('POST', '/dispense', body),
};
