/** The built-in check in its own thread (section 10.6), so that the board stays quick to use. */
import type { ReviewInput } from '../serialize/types.ts';
import { runCheck } from './builtin.ts';
import type { ProblemChecks } from './checks.ts';
import type { Meaning } from './meaning.ts';

export interface CheckRequest {
  input: ReviewInput;
  checks?: ProblemChecks;
  /** How near the board's wording is to each item; `null` where that could not be worked out. */
  meaning?: Meaning | null;
}

self.onmessage = ({ data }: MessageEvent<CheckRequest>) => {
  // A failure reaches the page as the worker's own error event.
  self.postMessage(runCheck(data.input, data.checks, data.meaning));
};
