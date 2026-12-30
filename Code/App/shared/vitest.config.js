import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Fuseau fixe : les tests donnent le même résultat sur toutes les machines
    // et on peut tester le passage à l'heure d'été (29 mars 2026 en France).
    env: { TZ: 'Europe/Paris' },
  },
});
