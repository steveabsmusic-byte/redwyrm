import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base relativa: funziona sia su GitHub Pages (sottocartella) sia su qualsiasi hosting.
// Due pagine: l'app (index.html) e il segnapunti da tavolo, installabile a parte (segnapunti.html).
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { rollupOptions: { input: { main: 'index.html', segnapunti: 'segnapunti.html' } } },
});
