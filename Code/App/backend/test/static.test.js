// Service de l'interface compilée (production) et page de développement.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createJsonStore } from '../src/store/json-store.js';
import { createApp } from '../src/app.js';

let dir, store;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'distributeur-static-'));
  store = await createJsonStore(path.join(dir, 'db.json'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); // Windows : fichier parfois encore ouvert
});

/** Faux build : dist/index.html + dist/assets/app-123.js */
async function fakeBuild() {
  const dist = path.join(dir, 'dist');
  await fs.mkdir(path.join(dist, 'assets'), { recursive: true });
  await fs.writeFile(path.join(dist, 'index.html'), '<!DOCTYPE html><title>app</title>');
  await fs.writeFile(path.join(dist, 'assets', 'app-123.js'), 'console.log(1)');
  return dist;
}

describe('production : frontend/dist', () => {
  it('sert la page et les fichiers', async () => {
    const app = createApp({ store, staticDir: await fakeBuild() });
    const page = await request(app).get('/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('<title>app</title>');
    expect(page.headers['cache-control']).toBe('no-cache');

    const js = await request(app).get('/assets/app-123.js');
    expect(js.status).toBe(200);
    expect(js.headers['content-type']).toMatch(/javascript/);
    expect(js.headers['cache-control']).toMatch(/immutable/);
  });

  it('l’API reste prioritaire et répond toujours en JSON', async () => {
    const app = createApp({ store, staticDir: await fakeBuild() });
    expect((await request(app).get('/api/state')).body.reservoirs).toHaveLength(3);
    const missing = await request(app).get('/api/nimporte');
    expect(missing.status).toBe(404);
    expect(missing.body.error).toMatch(/Route inconnue/);
  });

  it('build absent : page d’aide (503)', async () => {
    const app = createApp({ store, staticDir: path.join(dir, 'pas-de-build') });
    const page = await request(app).get('/');
    expect(page.status).toBe(503);
    expect(page.text).toContain('npm run build');
  });
});

it('développement : renvoie vers Vite', async () => {
  const app = createApp({ store, staticDir: false });
  const page = await request(app).get('/');
  expect(page.status).toBe(200);
  expect(page.text).toContain('localhost:5173');
  expect((await request(app).get('/api/state')).status).toBe(200);
});
