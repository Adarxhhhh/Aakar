import { logError } from '../shared/logger';

interface TrustedTypesFactory {
  createPolicy(
    name: string,
    rules: { createScriptURL(url: string): string },
  ): {
    createScriptURL(url: string): string;
  };
}

/** The CSP requires Trusted Types; this policy allows exactly one script URL. */
function workerUrl(): string {
  const factory = (window as Window & { trustedTypes?: TrustedTypesFactory }).trustedTypes;
  const policy = factory?.createPolicy('aakar-sw', {
    createScriptURL: (url) => {
      if (url !== './sw.js') throw new TypeError('Unexpected worker URL');
      return url;
    },
  });
  return policy ? policy.createScriptURL('./sw.js') : './sw.js';
}

export type ApplyUpdate = () => void;

/** Calls `onUpdate` when a new version is waiting. The page reloads only if the user accepts it. */
export async function registerServiceWorker(onUpdate: (apply: ApplyUpdate) => void): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register(workerUrl());
    const offer = (worker: ServiceWorker) =>
      onUpdate(() => {
        navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
        worker.postMessage('SKIP_WAITING');
      });
    if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
      });
    });
  } catch (error) {
    logError('service worker registration failed', error);
  }
}
