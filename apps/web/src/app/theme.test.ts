import { expect, it } from 'vitest';
import { nextTheme, parseTheme } from './theme';

it('accepts only known themes', () => {
  expect(parseTheme('dark')).toBe('dark');
  expect(parseTheme('<script>')).toBe('system');
  expect(parseTheme(null)).toBe('system');
});

it('cycles system, light, dark', () => {
  expect(nextTheme('system')).toBe('light');
  expect(nextTheme('light')).toBe('dark');
  expect(nextTheme('dark')).toBe('system');
});
