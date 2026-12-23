import React from 'react';
import { createRoot } from 'react-dom/client';
import { LifeCounter } from './lifecounter.jsx';
import './lifecounter.css';

createRoot(document.getElementById('root')).render(<LifeCounter />);
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}));
}
