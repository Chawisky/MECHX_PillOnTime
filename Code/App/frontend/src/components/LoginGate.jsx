// Écran de connexion, affiché seulement si le serveur est protégé par un mot de passe (APP_PASSWORD).
// Tant que la session n'est pas ouverte, le reste de l'application n'est pas chargé.

import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { Icon } from './Icon.jsx';

const AuthCtx = createContext({ required: false });
/** { required } : l'app est-elle protégée par mot de passe ? (pour le bouton « Se déconnecter ») */
export const useAuth = () => useContext(AuthCtx);

export function LoginGate({ children }) {
  const [auth, setAuth] = useState(null); // { required, ok } ou null pendant la vérification
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Serveur injoignable : on laisse l'app s'afficher, elle montre elle-même l'erreur
    api.auth().then(setAuth, () => setAuth({ required: false, ok: true }));
  }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.login(password);
      setAuth({ required: true, ok: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!auth) return null;
  if (auth.ok) return <AuthCtx.Provider value={auth}>{children}</AuthCtx.Provider>;
  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand-mark">
          <Icon name="pill" />
        </div>
        <h1>Distributeur de pilules</h1>
        <p className="muted">Entre le mot de passe pour ouvrir l’application.</p>
        <input type="password" autoFocus autoComplete="current-password" placeholder="Mot de passe" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="login-error">{error}</p>}
        <button className="btn primary" disabled={busy || !password}>
          {busy ? 'Connexion…' : 'Se connecter'}
        </button>
      </form>
    </div>
  );
}
