import { describe, expect, it } from 'vitest';
import {
  capacityText,
  estimate,
  estimatesSchema,
  parseAmount,
  readShare,
  rounded,
  withResults,
  type Inputs,
} from './estimate.ts';

const inputs: Inputs = {
  dau: 10_000_000,
  actionsPerUserPerDay: 20,
  readWriteRatio: '9:1',
  avgPayloadBytes: 1000,
  retentionYears: 5,
  replicationFactor: 3,
};

describe('the back-of-envelope calculator', () => {
  it('works out the rates, storage and bandwidth of section 5.5', () => {
    const results = estimate(inputs);
    const daily = 200_000_000;
    expect(results.avgReadQps).toBeCloseTo((daily * 0.9) / 86_400);
    expect(results.avgWriteQps).toBeCloseTo((daily * 0.1) / 86_400);
    // The peak factor is 3 unless another is given.
    expect(results.peakReadQps).toBeCloseTo(results.avgReadQps! * 3);
    expect(estimate({ ...inputs, peakFactor: 2 }).peakWriteQps).toBeCloseTo(results.avgWriteQps! * 2);
    expect(results.storagePerDayBytes).toBeCloseTo(daily * 0.1 * 1000 * 3);
    expect(results.totalStorageBytes).toBeCloseTo(results.storagePerDayBytes! * 365 * 5);
    expect(results.bandwidthBytesPerSec).toBeCloseTo((daily * 1000) / 86_400);
  });

  it('shows what it can, and keeps results only when it has them all', () => {
    expect(estimate({})).toEqual({});
    expect(estimate({ dau: 100, avgPayloadBytes: 10 })).toEqual({});
    expect(Object.keys(estimate({ dau: 100, actionsPerUserPerDay: 1, avgPayloadBytes: 10 }))).toEqual([
      'bandwidthBytesPerSec',
    ]);
    expect(withResults({ dau: 5 })).toEqual({ dau: 5 });
    const kept = withResults(inputs);
    expect(estimatesSchema.parse(kept).results?.totalStorageBytes).toBeGreaterThan(0);
  });

  it('reads ratios and short numbers, and refuses nonsense', () => {
    expect(readShare('100:1')).toBeCloseTo(100 / 101);
    for (const bad of ['', '1', '0:0', 'a:b', '1:-1']) expect(readShare(bad)).toBeUndefined();
    expect([parseAmount('10m'), parseAmount('1.5 K'), parseAmount('2,000')]).toEqual([1e7, 1500, 2000]);
    for (const bad of ['', '-1', 'ten', '1e400', '9'.repeat(30)]) expect(parseAmount(bad)).toBeUndefined();
  });

  it('rounds to powers of ten', () => {
    expect(rounded(20_833, 'count')).toBe('10 thousand');
    expect(rounded(62_500, 'count')).toBe('100 thousand');
    expect(rounded(2314, 'count')).toBe('1 thousand');
    expect(rounded(0.2, 'count')).toBe('under 1');
    expect(rounded(0, 'count')).toBe('0');
    expect(rounded(6e10, 'bytes')).toBe('100 GB');
    expect(rounded(undefined, 'bytes')).toBe('—');
  });

  it('writes only the lines it can into a capacity box', () => {
    expect(capacityText(estimate(inputs))).toBe(
      [
        'Capacity',
        'Reads: 1 thousand/s, peak 10 thousand/s',
        'Writes: 100/s, peak 1 thousand/s',
        'Storage: 100 GB a day, 100 TB in all',
        'Bandwidth: 1 MB/s',
      ].join('\n'),
    );
    const bandwidth = estimate({ dau: 1e6, actionsPerUserPerDay: 10, avgPayloadBytes: 100 });
    expect(capacityText(bandwidth)).toBe('Capacity\nBandwidth: 10 KB/s');
  });
});
