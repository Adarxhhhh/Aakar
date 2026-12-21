// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

afterEach(cleanup);

function Broken(): never {
  throw new Error('the cache said Bearer abcdef0123456789 to nobody');
}

describe('the screen shown when the page breaks', () => {
  it('says what happened, that the work is safe, one thing to try, and keeps the code under Details', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveProperty('tagName', 'MAIN');
    expect(screen.getByRole('heading').textContent).toMatch(/went wrong/);
    expect(screen.getByText(/saved work is still on this device/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    const details = screen.getByText('Details').closest('details')!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('Error: the cache said');
    // The details are masked as a log is.
    expect(details.textContent).not.toContain('abcdef0123456789');
  });

  it('shows the page when nothing is wrong', () => {
    render(
      <ErrorBoundary>
        <p>all well</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('all well')).toBeTruthy();
  });
});
