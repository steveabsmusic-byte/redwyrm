import React from 'react';
import { createRoot } from 'react-dom/client';
import App, { SafeArea } from './App.jsx';
import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cinzel-decorative/700.css';
import './styles.css';

createRoot(document.getElementById('root')).render(<SafeArea><App /></SafeArea>);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}
