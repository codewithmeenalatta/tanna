import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './i18n';
import './index.css';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';

// A photo that fails to load shows the neutral Taana placeholder instead of the browser's broken-image icon.
window.addEventListener(
  'error',
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || img.src.endsWith('/placeholder.svg')) return;
    if (img.getAttribute('aria-hidden') === 'true') img.style.visibility = 'hidden';
    else {
      img.removeAttribute('srcset');
      img.src = '/placeholder.svg';
    }
  },
  true,
);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
