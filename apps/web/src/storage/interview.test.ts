/** A board's interview: its setup, step, clock and notes, kept and carried. */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { setup } from '../editor/testing.ts';
import { browserEnvironment } from '../engine/index.ts';
import { writeAakar, readAakar } from '../files/aakar.ts';
import { readBoard } from './boards.ts';
import { AakarDB } from './db.ts';
import { Session, type BoardSetup } from './session.ts';

const sessions: Session[] = [];
let databases = 0;
let now = 1_000_000;
const env = { ...browserEnvironment, now: () => now };

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.dispose();
});

async function tab(database: string) {
  const kit = setup();
  const session = new Session({
    editor: kit.editor,
    env,
    untitled: 'Untitled board',
    preferences: { read: () => ({ theme: 'dark' }), apply: () => undefined },
    database,
  });
  sessions.push(session);
  await session.start();
  return { ...kit, session };
}

const close = async (session: Session) => {
  sessions.splice(sessions.indexOf(session), 1);
  await session.dispose();
};

async function stored(database: string, id: string) {
  const db = new AakarDB(database);
  const board = await readBoard(db, id);
  db.close();
  return board!;
}

const chosen: BoardSetup = {
  problem: { id: 'bitly', title: 'Bitly', summary: 'Short links.' },
  level: 'staff',
  frameworkId: 'standard-v1',
  mode: 'practice',
  durationMin: 35,
};

describe('a board’s interview', () => {
  it('starts as asked, and keeps its step, notes and clock through a reload', async () => {
    const name = `interview-${++databases}`;
    const first = await tab(name);
    await first.session.newBoard(chosen);
    const id = first.session.current().boardId!;
    expect(first.session.current()).toMatchObject({
      title: 'Bitly',
      meta: { level: 'staff', activeStepId: 'requirements', timer: { durationMin: 35, startedAt: null } },
    });

    await first.session.startTimer();
    now += 90_000;
    await first.session.setStep('api');
    first.draw('r', [100, 100], [200, 180]);
    await first.session.updateNotes((notes) => ({ ...notes, data_flow: { steps: ['1. Ask'] } }));
    await first.session.updateMeta((meta) => ({ ...meta, doneSteps: ['requirements'], hintsShown: 1 }));
    await first.session.flush();

    const kept = await stored(name, id);
    expect(kept.meta).toMatchObject({ activeStepId: 'api', doneSteps: ['requirements'], hintsShown: 1 });
    expect(kept.meta.timer.elapsedByStepSec).toEqual({ requirements: 90 });
    expect(kept.notes.data_flow).toEqual({ steps: ['1. Ask'] });
    expect(kept.elements[0]!.customData).toEqual({ stepId: 'api' });

    // The file carries all of it.
    const carried = await readAakar(writeAakar(kept, new Date(now)), now);
    expect(carried.meta).toEqual(kept.meta);
    expect(carried.notes).toEqual(kept.notes);

    await close(first.session);
    const second = await tab(name);
    expect(second.session.current().meta.activeStepId).toBe('api');
    expect(second.engine.stepId).toBe('api');
    expect(second.session.current().notes).toEqual(kept.notes);
  });

  it('refuses a step the framework does not have', async () => {
    const open = await tab(`interview-${++databases}`);
    await open.session.setStep('nothing');
    expect(open.session.current().meta.activeStepId).toBe('requirements');
  });

  it('times a mock interview from the start, and stops the clock of a board left behind', async () => {
    const name = `interview-${++databases}`;
    const open = await tab(name);
    const before = open.session.current().boardId!;
    await open.session.newBoard({ ...chosen, mode: 'mock', frameworkId: 'radio' });
    const mock = open.session.current().boardId!;
    expect(open.session.current().meta.timer.startedAt).toBe(now);
    now += 5000;
    await open.session.open(before);
    expect((await stored(name, mock)).meta.timer).toMatchObject({
      startedAt: null,
      elapsedByStepSec: { requirements: 5 },
    });
  });

  it('clears the time on every step and stops the clock, and keeps the length of the session', async () => {
    const name = `interview-${++databases}`;
    const open = await tab(name);
    await open.session.newBoard({ ...chosen, mode: 'mock', frameworkId: 'radio' });
    now += 5000;
    await open.session.setStep('architecture');
    now += 7000;
    expect(open.session.current().meta.timer.elapsedByStepSec).toEqual({ requirements: 5 });
    await open.session.resetTimer();
    const { timer } = open.session.current().meta;
    expect(timer).toMatchObject({ elapsedByStepSec: {}, startedAt: null, pausedAt: null });
    expect(timer.durationMin).toBeGreaterThan(0);
    // Started again, it counts from nothing.
    await open.session.startTimer();
    now += 3000;
    await open.session.pauseTimer();
    expect(open.session.current().meta.timer.elapsedByStepSec).toEqual({ architecture: 3 });
  });

  it('puts the times back, stopped, when the reset is taken back, unless the clock has been used since', async () => {
    const open = await tab(`interview-${++databases}`);
    await open.session.newBoard({ ...chosen, mode: 'mock', frameworkId: 'radio' });
    now += 5000;
    await open.session.setStep('architecture');
    now += 7000;
    const undo = await open.session.resetTimer();
    expect(open.session.current().meta.timer.elapsedByStepSec).toEqual({});
    await undo?.();
    // What was running is counted up to the reset, and the clock stays stopped.
    expect(open.session.current().meta.timer).toMatchObject({
      elapsedByStepSec: { requirements: 5, architecture: 7 },
      startedAt: null,
    });
    // A second way back, after the clock has run again, changes nothing.
    const again = await open.session.resetTimer();
    await open.session.startTimer();
    now += 2000;
    await open.session.pauseTimer();
    await again?.();
    expect(open.session.current().meta.timer.elapsedByStepSec).toEqual({ architecture: 2 });
  });

  it('has no way back from a reset that cleared nothing', async () => {
    const open = await tab(`interview-${++databases}`);
    expect(await open.session.resetTimer()).toBeNull();
  });

  it('leaves a clock that has counted nothing as it is', async () => {
    const open = await tab(`interview-${++databases}`);
    const before = open.session.current().meta;
    await open.session.resetTimer();
    expect(open.session.current().meta).toEqual(before);
  });

  it('changes nothing on a board that is only being looked at', async () => {
    const name = `interview-${++databases}`;
    await tab(name);
    const second = await tab(name);
    await second.session.openReadOnly();
    await second.session.updateNotes((notes) => ({ ...notes, data_flow: { steps: ['no'] } }));
    await second.session.startTimer();
    expect(second.session.current().notes).toEqual({});
    expect(second.session.current().meta.timer.startedAt).toBeNull();
  });
});
