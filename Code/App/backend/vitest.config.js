import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Même fuseau que le serveur : les heures des prises sont en heure de Paris.
    env: { TZ: 'Europe/Paris' },
  },
});
