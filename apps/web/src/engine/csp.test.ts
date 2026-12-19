import { expect, it, vi } from 'vitest';

// The Content Security Policy forbids building code from strings, so validation must never try.
it('validates without calling the Function constructor', async () => {
  const original = globalThis.Function;
  const attempts = vi.fn();
  globalThis.Function = new Proxy(original, {
    construct(target, args) {
      attempts();
      return Reflect.construct(target, args);
    },
  });
  try {
    vi.resetModules();
    const { createElement } = await import('./elements/create.ts');
    const { testEnvironment } = await import('./testing.ts');
    createElement({ type: 'rectangle', x: 0, y: 0 }, testEnvironment());
  } finally {
    globalThis.Function = original;
  }
  expect(attempts).not.toHaveBeenCalled();
});
