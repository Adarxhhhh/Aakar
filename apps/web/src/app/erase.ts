/**
 * "Delete all my data" (section 12.7): the database, every cache, the service worker and the small preferences
 * kept in the browser. Each part is tried on its own, so that one that cannot be removed does not stop the rest,
 * and what could not be removed is named.
 */
import { logError } from '../shared/logger';

/** The places this origin keeps anything, as the browser offers them. Replaceable, so that it can be tested. */
export interface Places {
  databases(): Promise<string[]>;
  deleteDatabase(name: string): Promise<void>;
  caches(): Promise<string[]>;
  deleteCache(name: string): Promise<void>;
  workers(): Promise<{ unregister(): Promise<unknown> }[]>;
  clearPreferences(): void;
}

export type Part = 'databases' | 'caches' | 'workers' | 'preferences';

/** The database the app makes, even where the browser cannot list the databases it holds. */
const OWN_DATABASE = 'aakar';

/** Removes everything. Returns the parts that could not be removed, empty when all went. */
export async function eraseEverything(places: Places): Promise<Part[]> {
  const failed: Part[] = [];
  const attempt = async (part: Part, work: () => Promise<unknown> | void) => {
    try {
      await work();
    } catch (error) {
      logError(`delete of ${part} failed`, error);
      failed.push(part);
    }
  };
  await attempt('databases', async () => {
    const names = new Set([OWN_DATABASE, ...(await places.databases())]);
    await Promise.all([...names].map((name) => places.deleteDatabase(name)));
  });
  await attempt('caches', async () => {
    await Promise.all((await places.caches()).map((name) => places.deleteCache(name)));
  });
  await attempt('workers', async () => {
    await Promise.all((await places.workers()).map((worker) => worker.unregister()));
  });
  await attempt('preferences', () => places.clearPreferences());
  return failed;
}

/** What the browser offers; each part is left out where the browser has no such thing. */
export function browserPlaces(): Places {
  return {
    databases: async () =>
      ((await indexedDB.databases?.()) ?? []).flatMap(({ name }) => (name === undefined ? [] : [name])),
    deleteDatabase: (name) =>
      new Promise((done, fail) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => done();
        request.onerror = () => fail(request.error ?? new Error('delete failed'));
        // Another tab still has it open; it is asked to let go, and told when it is gone.
        request.onblocked = () => undefined;
      }),
    caches: async () => (typeof caches === 'undefined' ? [] : caches.keys()),
    deleteCache: async (name) => {
      await caches.delete(name);
    },
    workers: async () =>
      'serviceWorker' in navigator ? [...(await navigator.serviceWorker.getRegistrations())] : [],
    clearPreferences: () => {
      localStorage.clear();
      sessionStorage.clear();
    },
  };
}
