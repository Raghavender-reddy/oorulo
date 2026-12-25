import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './index.css';
import { keepAppUpdated } from './shared/lib/keepAppUpdated';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in document');
}

keepAppUpdated();

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
