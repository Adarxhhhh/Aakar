/** Section 12.1: before a version that rewrites stored data, a copy is offered, and it is taken from the old data. */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { AakarDB, openDatabase, rewritesFrom, SCHEMA, storedVersion, type SchemaVersion } from './db';

const REWRITING: readonly SchemaVersion[] = [
  ...SCHEMA,
  {
    version: 3,
    stores: {},
    rewrites: true,
    upgrade: (transaction) => transaction.table('settings').toCollection().modify({ value: 'rewritten' }),
  },
];

let counter = 0;
const nameOf = () => `rewrite-${(counter += 1)}`;

async function olderDatabase(name: string): Promise<void> {
  const db = new AakarDB(name);
  await db.open();
  await db.settings.put({ key: 'lastBoard', value: 'original' });
  db.close();
}

describe('the database history', () => {
  it('does not ask for a copy for the versions there are, which only add tables', () => {
    expect(SCHEMA.some((step) => step.rewrites)).toBe(false);
    expect(rewritesFrom(1)).toBe(false);
  });

  it('asks only where a stored version is older than one that rewrites', () => {
    expect(rewritesFrom(0, REWRITING)).toBe(false);
    expect(rewritesFrom(1, REWRITING)).toBe(true);
    expect(rewritesFrom(2, REWRITING)).toBe(true);
    expect(rewritesFrom(3, REWRITING)).toBe(false);
  });

  it('reads the version a database is at, and 0 for none, without making one', async () => {
    const name = nameOf();
    expect(await storedVersion(name)).toBe(0);
    expect(await Dexie.exists(name)).toBe(false);
    await olderDatabase(name);
    expect(await storedVersion(name)).toBe(2);
  });
});

describe('openDatabase', () => {
  it('shows the old data to the backup before rewriting it', async () => {
    const name = nameOf();
    await olderDatabase(name);
    let seen: unknown;
    const db = await openDatabase(
      name,
      async (old) => {
        seen = (await old.settings.get('lastBoard'))?.value;
        expect(old.verno).toBe(2);
      },
      REWRITING,
    );
    expect(seen).toBe('original');
    expect((await db.settings.get('lastBoard'))?.value).toBe('rewritten');
    db.close();
  });

  it('does not upgrade when the backup fails', async () => {
    const name = nameOf();
    await olderDatabase(name);
    await expect(
      openDatabase(
        name,
        async () => {
          throw new Error('stop');
        },
        REWRITING,
      ),
    ).rejects.toThrow('stop');
    expect(await storedVersion(name)).toBe(2);
  });

  it('does not ask for a new database, or one that is current, or when nothing is waiting', async () => {
    const fresh = nameOf();
    let asked = 0;
    const count = async () => void (asked += 1);
    (await openDatabase(fresh, count, REWRITING)).close();
    (await openDatabase(fresh, count, REWRITING)).close();
    expect(asked).toBe(0);
    const plain = nameOf();
    await olderDatabase(plain);
    (await openDatabase(plain, count)).close();
    expect(asked).toBe(0);
  });
});
