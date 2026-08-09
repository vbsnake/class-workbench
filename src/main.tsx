import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './styles.css';

let updateServiceWorker = (_reload = false) => Promise.resolve();
updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh() {
    window.dispatchEvent(new CustomEvent('workbench-update-ready', { detail: updateServiceWorker }));
  },
  onOfflineReady() {
    window.dispatchEvent(new CustomEvent('workbench-offline-ready'));
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
