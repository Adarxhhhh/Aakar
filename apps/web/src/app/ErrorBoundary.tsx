import { Component, type ReactNode } from 'react';
import { describeError, logError } from '../shared/logger';
import i18n from './i18n';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean; details: string }> {
  override state = { failed: false, details: '' };

  static getDerivedStateFromError(error: unknown) {
    // The name and message only, masked as the log is: never a request, a header or what was on a board.
    return { failed: true, details: describeError(error) };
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
        <p>{i18n.t('error.try')}</p>
        <button type="button" onClick={() => location.reload()}>
          {i18n.t('error.reload')}
        </button>
        <details>
          <summary>{i18n.t('error.details')}</summary>
          <p>{this.state.details}</p>
        </details>
      </main>
    );
  }
}
