/** Randomness and time come in from outside, so tests and replays are deterministic. */
export interface Environment {
  now(): number;
  /** A non-negative integer below 2^31, for seeds and version nonces. */
  randomInt(): number;
  id(): string;
}

const ALPHABET = 'useandom26T198340PX75pxJACKVERYMINDBUSHWOLFGQZbfghjklqvwyzrict_-';

const randomWords = (count: number) => crypto.getRandomValues(new Uint32Array(count));

export const browserEnvironment: Environment = {
  now: () => Date.now(),
  randomInt: () => (randomWords(1)[0] ?? 0) >>> 1,
  // 21 characters from 64 symbols; masking with 63 keeps the choice uniform.
  id: () => Array.from(randomWords(21), (word) => ALPHABET[word & 63]).join(''),
};
