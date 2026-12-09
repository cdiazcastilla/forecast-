import { defineConfig } from 'vite';

// base relativa para que funcione en GitHub Pages (https://usuario.github.io/forecast-/)
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    rollupOptions: { input: { main: 'index.html', login: 'login.html' } },
  },
  worker: { format: 'es' },
});
