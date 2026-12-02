import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './styles.css';
import './core/theme';
import './core/alarm';
import { devices } from './core/devices';
import App from './App';

registerSW({ immediate: true });
devices.init();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
