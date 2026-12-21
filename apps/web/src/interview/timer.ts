/**
 * The session clock (sections 6.3 and 6.4). Time is added to the step being worked on. Only what has
 * been counted and when counting last began are stored, so nothing needs to tick while saved.
 */
import type { BoardMeta } from '../files/board.ts';
import type { Framework, Step } from './frameworks.ts';

export type Timer = BoardMeta['timer'];

/** The longest an untimed clock is believed to have run while nobody was here. */
const UNTIMED_STRETCH_SEC = 4 * 60 * 60;

export const isRunning = (timer: Timer): boolean => timer.startedAt !== null;

/** Seconds since counting last began; zero when it is not. */
const stretch = (timer: Timer, now: number) =>
  timer.startedAt === null ? 0 : Math.max(0, (now - timer.startedAt) / 1000);

/** Seconds spent on each step, including the stretch still running. */
export function spent(timer: Timer, stepId: string, activeStepId: string, now: number): number {
  const counted = timer.elapsedByStepSec[stepId] ?? 0;
  return stepId === activeStepId ? counted + stretch(timer, now) : counted;
}

export function total(timer: Timer, now: number): number {
  const counted = Object.values(timer.elapsedByStepSec).reduce((sum, value) => sum + value, 0);
  return counted + stretch(timer, now);
}

/** Adds the running stretch to a step. */
function counted(timer: Timer, stepId: string, now: number): Timer['elapsedByStepSec'] {
  if (!isRunning(timer)) return timer.elapsedByStepSec;
  const seconds = (timer.elapsedByStepSec[stepId] ?? 0) + stretch(timer, now);
  return { ...timer.elapsedByStepSec, [stepId]: Math.round(seconds * 10) / 10 };
}

export const start = (timer: Timer, now: number): Timer =>
  isRunning(timer) ? timer : { ...timer, startedAt: now, pausedAt: null };

export const pause = (timer: Timer, activeStepId: string, now: number): Timer =>
  isRunning(timer)
    ? { ...timer, elapsedByStepSec: counted(timer, activeStepId, now), startedAt: null, pausedAt: now }
    : timer;

/** Back to nothing counted and nothing running; the length of the session is kept. */
export const reset = (timer: Timer): Timer => ({
  ...timer,
  elapsedByStepSec: {},
  startedAt: null,
  pausedAt: null,
});

/** Whether there is anything to reset: time counted, or a clock running. */
export const isUsed = (timer: Timer): boolean =>
  isRunning(timer) || Object.values(timer.elapsedByStepSec).some((seconds) => seconds > 0);

/** What was running is counted to the step being left, and goes on in the next. */
export const leaveStep = (timer: Timer, activeStepId: string, now: number): Timer =>
  isRunning(timer)
    ? { ...timer, elapsedByStepSec: counted(timer, activeStepId, now), startedAt: now }
    : timer;

/**
 * A clock found running when its board is opened goes on from where it was, unless it has been left
 * longer than a whole session: then nobody was here, and it is paused without counting that time.
 */
export function reopened(timer: Timer, now: number): Timer {
  const longest = timer.durationMin ? timer.durationMin * 60 : UNTIMED_STRETCH_SEC;
  if (stretch(timer, now) <= longest) return timer;
  return { ...timer, startedAt: null, pausedAt: now };
}

/** The seconds a step is meant to take, or null in an untimed session. */
export const budget = (timer: Timer, step: Step): number | null =>
  timer.durationMin ? timer.durationMin * 60 * step.timeShare : null;

/** Share of a step's budget at which it is worth saying so (section 6.4). */
export const NUDGE_AT = 0.8;

export type StepState = 'notStarted' | 'inProgress' | 'done';

export function stateOf(meta: BoardMeta, stepId: string, now: number): StepState {
  if (meta.doneSteps?.includes(stepId)) return 'done';
  return spent(meta.timer, stepId, meta.activeStepId, now) > 0 ? 'inProgress' : 'notStarted';
}

/** Minutes and seconds, with a leading plus for time over. */
export function clock(seconds: number): string {
  const whole = Math.floor(Math.abs(seconds));
  const text = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
  return seconds < 0 && whole > 0 ? `+${text}` : text;
}

/** How much of each step's work there is, for a framework's chips. */
export const budgets = (timer: Timer, framework: Framework): (number | null)[] =>
  framework.steps.map((step) => budget(timer, step));
