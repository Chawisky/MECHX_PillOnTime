// Protection par mot de passe (APP_PASSWORD) pour la mise en ligne.

import { describe, it, expect, afterEach } from 'vitest';
import { startServer, connect } from './helpers.js';

let srv;
afterEach(async () => {
  await srv?.stop();
});

/** Cookie de session renvoyé par POST /api/login. */
async function login(password) {
  const res = await srv.api('POST', '/api/login', { password });
  return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

describe('sans APP_PASSWORD (réseau local)', () => {
  it('accès libre, comme avant', async () => {
    srv = await startServer();
    expect((await srv.api('GET', '/api/auth')).body).toEqual({ required: false, ok: true });
    expect((await srv.api('GET', '/api/state')).status).toBe(200);
  });
});

describe('avec APP_PASSWORD', () => {
  it('API refusée sans session ; /api/health et /api/auth restent ouverts', async () => {
    srv = await startServer({ appPassword: 'sesame' });
    expect((await srv.api('GET', '/api/state')).status).toBe(401);
    expect((await srv.api('POST', '/api/dispense', { qty: [1, 0, 0] })).status).toBe(401);
    expect((await srv.api('GET', '/api/health')).body).toEqual({ ok: true });
    expect((await srv.api('GET', '/api/auth')).body).toEqual({ required: true, ok: false });
  });

  it('mauvais mot de passe : 401, pas de cookie', async () => {
    srv = await startServer({ appPassword: 'sesame' });
    const r = await login('faux');
    expect(r.status).toBe(401);
    expect(r.cookie).toBeUndefined();
  });

  it('bon mot de passe : le cookie ouvre l’API et /ws/app', async () => {
    srv = await startServer({ appPassword: 'sesame' });
    const { status, cookie } = await login('sesame');
    expect(status).toBe(200);
    expect(cookie).toMatch(/^distrib_session=/);
    expect((await srv.api('GET', '/api/state', undefined, { cookie })).status).toBe(200);
    expect((await srv.api('GET', '/api/auth', undefined, { cookie })).body.ok).toBe(true);

    await expect(connect(srv.ws('/ws/app'))).rejects.toThrow(/401/);
    const ws = await connect(srv.ws('/ws/app'), () => {}, { headers: { cookie } });
    ws.close();
  });

  it('cookie falsifié : refusé', async () => {
    srv = await startServer({ appPassword: 'sesame' });
    const cookie = `distrib_session=${Date.now() + 1e9}.faux`;
    expect((await srv.api('GET', '/api/state', undefined, { cookie })).status).toBe(401);
  });

  it('l’ESP32 garde son propre jeton (pas de mot de passe)', async () => {
    srv = await startServer({ appPassword: 'sesame', deviceMode: 'ws' });
    const ws = await connect(srv.ws('/ws/device?token=secret'));
    ws.close();
  });
});
