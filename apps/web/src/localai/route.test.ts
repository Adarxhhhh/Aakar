/** Sorting what a runtime threw into what the person is told (section 10.11). */
import { describe, expect, it } from 'vitest';
import { classify, reasonOf, RouteError } from './route.ts';

describe('what a runtime threw', () => {
  it('is read as text whether it is an error, a string from a worker or a plain object', () => {
    expect(reasonOf(new Error('boom'))).toBe('boom');
    expect(reasonOf('Cannot fetch the file')).toBe('Cannot fetch the file');
    expect(reasonOf({ message: 'from an object' })).toBe('from an object');
    expect(reasonOf(undefined)).toBe('The model library reported an error.');
  });

  it('keeps only the address of a download, never what follows its question mark', () => {
    const text =
      'Cannot fetch https://us.aws.cdn.hf.co/xet-bridge-us/a/b?X-Amz-Signature=abc123&Expires=1 (status 503)';
    expect(reasonOf(new Error(text))).toBe(
      'Cannot fetch https://us.aws.cdn.hf.co/xet-bridge-us/a/b (status 503)',
    );
  });

  it('is sorted by its name and words', () => {
    expect(classify(Object.assign(new Error('x'), { name: 'QuotaExceededError' }))).toBe('space');
    expect(classify(new Error('Failed to execute put on Cache: Quota exceeded.'))).toBe('space');
    expect(classify(Object.assign(new Error('x'), { name: 'DeviceLostError' }))).toBe('gpu');
    expect(classify('WebGPU is not supported')).toBe('gpu');
    expect(classify(new Error('Out of memory while allocating'))).toBe('memory');
    expect(classify(Object.assign(new Error('x'), { name: 'IntegrityError' }))).toBe('integrity');
    expect(classify('Cannot fetch https://huggingface.co/x, status 503')).toBe('network');
    expect(classify(new RouteError('unreachable', 'x'))).toBe('unreachable');
    expect(classify(new Error('something else entirely'))).toBe('other');
  });
});
