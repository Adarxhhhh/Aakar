import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import Dexie from 'dexie';
import { AakarDB } from '../storage/db';
import { browserPlaces, eraseEverything, type Places } from './erase';

function fakePlaces(over: Partial<Places> = {}): Places & { gone: string[] } {
  const gone: string[] = [];
  return {
    gone,
    databases: async () => ['other'],
    deleteDatabase: async (name) => void gone.push(`db:${name}`),
    caches: async () => ['aakar-shell-1', 'webllm/model'],
    deleteCache: async (name) => void gone.push(`cache:${name}`),
    workers: async () => [{ unregister: async () => void gone.push('worker') }],
    clearPreferences: () => void gone.push('preferences'),
    ...over,
  };
}

describe('eraseEverything', () => {
  it('removes the database, every cache, the worker and the preferences', async () => {
    const places = fakePlaces();
    expect(await eraseEverything(places)).toEqual([]);
    expect(places.gone.sort()).toEqual(
      ['cache:aakar-shell-1', 'cache:webllm/model', 'db:aakar', 'db:other', 'preferences', 'worker'].sort(),
    );
  });

  it('removes its own database even where the browser cannot list them', async () => {
    const places = fakePlaces({ databases: async () => [] });
    await eraseEverything(places);
    expect(places.gone).toContain('db:aakar');
  });

  it('carries on past a part that fails, and names it', async () => {
    const places = fakePlaces({
      caches: async () => {
        throw new Error('no cache');
      },
    });
    expect(await eraseEverything(places)).toEqual(['caches']);
    expect(places.gone).toContain('worker');
    expect(places.gone).toContain('preferences');
  });

  it('deletes a real database and everything kept in the browser', async () => {
    const db = new AakarDB('aakar');
    await db.open();
    await db.settings.put({ key: 'lastBoard', value: 'x' });
    db.close();
    const kept = () => {
      const map = new Map([['aakar.theme', 'dark']]);
      return { map, clear: () => map.clear() };
    };
    const local = kept();
    const session = kept();
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', session);
    expect(await eraseEverything(browserPlaces())).toEqual([]);
    vi.unstubAllGlobals();
    expect(await Dexie.exists('aakar')).toBe(false);
    expect(local.map.size).toBe(0);
    expect(session.map.size).toBe(0);
  });
});
