import { describe, expect, it } from 'vitest';
import { systemTimingSafeComparer } from '../../src/adapters/timing-safe-comparer-adapter';

const SAME_TEXT = 'a'.repeat(64);
const OTHER_TEXT = `${'a'.repeat(63)}b`;

describe('the system timing-safe comparer', () => {
  it('reports equal texts as equal', () => {
    expect(systemTimingSafeComparer().equal({ left: SAME_TEXT, right: SAME_TEXT })).toBe(true);
  });

  it('reports texts that differ in one character as different', () => {
    expect(systemTimingSafeComparer().equal({ left: SAME_TEXT, right: OTHER_TEXT })).toBe(false);
  });

  it('reports texts of different lengths as different without throwing', () => {
    expect(systemTimingSafeComparer().equal({ left: SAME_TEXT, right: 'a' })).toBe(false);
  });
});
