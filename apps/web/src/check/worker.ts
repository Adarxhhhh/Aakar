/** The built-in check in its own thread (section 10.6), so that the board stays quick to use. */
import type { ReviewInput } from '../serialize/types.ts';
import { runCheck } from './builtin.ts';
import type { ProblemChecks } from './checks.ts';

export interface CheckRequest {
  input: ReviewInput;
  checks?: ProblemChecks;
}

self.onmessage = ({ data }: MessageEvent<CheckRequest>) => {
  // A failure reaches the page as the worker's own error event.
  self.postMessage(runCheck(data.input, data.checks));
};
