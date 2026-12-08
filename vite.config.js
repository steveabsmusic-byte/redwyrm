import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base relativa: funziona sia su GitHub Pages (sottocartella) sia su qualsiasi hosting
export default defineConfig({ plugins: [react()], base: './' });
