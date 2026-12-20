/** The back-of-envelope calculator (section 5.5). Pure, so that the formulas can be checked. */
import { z } from 'zod';

const amount = z.number().min(0).max(1e18).optional();

export const resultsSchema = z.strictObject({
  avgReadQps: z.number(),
  avgWriteQps: z.number(),
  peakReadQps: z.number(),
  peakWriteQps: z.number(),
  storagePerDayBytes: z.number(),
  totalStorageBytes: z.number(),
  bandwidthBytesPerSec: z.number(),
});

/** What is kept in the Requirements notes, as section 5.5 shapes it. */
export const estimatesSchema = z.strictObject({
  dau: amount,
  actionsPerUserPerDay: amount,
  readWriteRatio: z.string().max(20).optional(),
  avgPayloadBytes: amount,
  retentionYears: amount,
  replicationFactor: amount,
  peakFactor: amount,
  results: resultsSchema.optional(),
});

export type Estimates = z.infer<typeof estimatesSchema>;
export type Inputs = Omit<Estimates, 'results'>;
export type Results = z.infer<typeof resultsSchema>;

export const PEAK_FACTOR = 3;
const DAY = 86_400;

const SCALES: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };

/** A number as typed, where "10m" means ten million. Undefined if it is not one. */
export function parseAmount(text: string): number | undefined {
  // Trimmed first: blanks on both sides of an optional letter make a slow pattern.
  const match = /^(\d+(?:\.\d+)?|\.\d+)\s*([kmb]?)$/i.exec(text.replaceAll(',', '').trim());
  if (!match) return undefined;
  const value = Number(match[1]) * (SCALES[match[2]!.toLowerCase()] ?? 1);
  return value <= 1e18 ? value : undefined;
}

/** The share of requests that are reads, from a ratio such as "100:1". */
export function readShare(ratio: string | undefined): number | undefined {
  const match = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(ratio ?? '');
  if (!match) return undefined;
  const [reads, writes] = [Number(match[1]), Number(match[2])];
  return reads + writes > 0 ? reads / (reads + writes) : undefined;
}

const times = (...parts: (number | undefined)[]): number | undefined =>
  parts.reduce<number | undefined>(
    (product, part) => (product === undefined || part === undefined ? undefined : product * part),
    1,
  );

/**
 * Whatever the inputs so far allow. `actionsPerUserPerDay` counts reads and writes together, and the
 * ratio splits them.
 */
export function estimate(inputs: Inputs): Partial<Results> {
  const { dau, actionsPerUserPerDay, avgPayloadBytes, retentionYears } = inputs;
  const peak = inputs.peakFactor ?? PEAK_FACTOR;
  const copies = inputs.replicationFactor ?? 1;
  const reads = readShare(inputs.readWriteRatio);
  const writes = reads === undefined ? undefined : 1 - reads;
  const daily = times(dau, actionsPerUserPerDay);

  const avgReadQps = times(daily, reads, 1 / DAY);
  const avgWriteQps = times(daily, writes, 1 / DAY);
  const storagePerDayBytes = times(daily, writes, avgPayloadBytes, copies);
  const found = {
    avgReadQps,
    avgWriteQps,
    peakReadQps: times(avgReadQps, peak),
    peakWriteQps: times(avgWriteQps, peak),
    storagePerDayBytes,
    totalStorageBytes: times(storagePerDayBytes, 365, retentionYears),
    bandwidthBytesPerSec: times(daily, avgPayloadBytes, 1 / DAY),
  };
  return Object.fromEntries(
    Object.entries(found).filter(([, value]) => value !== undefined && Number.isFinite(value)),
  );
}

/** The inputs with their results, which are kept only when every one of them could be worked out. */
export function withResults(inputs: Inputs): Estimates {
  const results = resultsSchema.safeParse(estimate(inputs));
  return results.success ? { ...inputs, results: results.data } : { ...inputs };
}

/** The nearest power of ten, as its exponent. */
export const magnitude = (value: number): number => Math.round(Math.log10(value));

const BYTES = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];
const COUNTS = ['', 'thousand', 'million', 'billion', 'trillion'];

/** A figure rounded to a power of ten, in words: "10 thousand", "100 GB". */
export function rounded(value: number | undefined, kind: 'count' | 'bytes'): string {
  if (value === undefined) return '—';
  if (value <= 0) return '0';
  const power = magnitude(value);
  // Below one there is nothing useful to say but that.
  if (power < 0) return kind === 'bytes' ? 'under 1 B' : 'under 1';
  const names = kind === 'bytes' ? BYTES : COUNTS;
  const step = Math.min(Math.floor(power / 3), names.length - 1);
  return `${10 ** (power - step * 3)} ${names[step]}`.trim();
}

/** The words of a capacity box. */
export function capacityText(results: Partial<Results>): string {
  const lines = [
    `Reads: ${rounded(results.avgReadQps, 'count')}/s, peak ${rounded(results.peakReadQps, 'count')}/s`,
    `Writes: ${rounded(results.avgWriteQps, 'count')}/s, peak ${rounded(results.peakWriteQps, 'count')}/s`,
    `Storage: ${rounded(results.storagePerDayBytes, 'bytes')} a day, ${rounded(results.totalStorageBytes, 'bytes')} in all`,
    `Bandwidth: ${rounded(results.bandwidthBytesPerSec, 'bytes')}/s`,
  ];
  return ['Capacity', ...lines.filter((line) => !line.includes('—'))].join('\n');
}
