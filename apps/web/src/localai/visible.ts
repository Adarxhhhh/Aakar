/** Resolves when the tab is in view (section 10.11: generation is paused while it is hidden), or when stopped. */
export function untilVisible(
  signal: AbortSignal,
  doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> = document,
): Promise<void> {
  if (doc.visibilityState === 'visible' || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      doc.removeEventListener('visibilitychange', check);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const check = () => {
      if (doc.visibilityState === 'visible') done();
    };
    doc.addEventListener('visibilitychange', check);
    signal.addEventListener('abort', done, { once: true });
  });
}
