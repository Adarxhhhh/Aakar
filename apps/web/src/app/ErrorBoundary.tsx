import { Component, type ReactNode } from 'react';
import { logError } from '../shared/logger';
import i18n from './i18n';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    logError('render failed', error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert">
        <h1>{i18n.t('error.title')}</h1>
        <p>{i18n.t('error.safe')}</p>
        <button type="button" onClick={() => location.reload()}>
          {i18n.t('error.reload')}
        </button>
      </main>
    );
  }
}
