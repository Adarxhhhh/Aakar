import '@fontsource-variable/caveat';
import '@fontsource-variable/fraunces';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { ErrorBoundary } from './app/ErrorBoundary';
import i18n from './app/i18n';
import './app/tokens.css';
import './app/forms.css';
import { APP_NAME } from './shared/appName';
import { isFramed } from './shared/framing';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

createRoot(root).render(
  <StrictMode>
    {isFramed(window) ? (
      <p role="alert">{i18n.t('framed', { name: APP_NAME })}</p>
    ) : (
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    )}
  </StrictMode>,
);
