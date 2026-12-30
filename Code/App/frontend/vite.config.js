import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En développement, Vite sert l'app sur le port 5173 et relaie l'API et les
// WebSockets vers le backend (port 3000) : le navigateur ne voit qu'une seule adresse.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true, // accessible depuis le téléphone (http://IP-du-PC:5173)
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
