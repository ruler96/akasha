import { expect, it } from 'vitest';
import type { Environment } from '../../src/environment-port';

const PRESENT_NAME = 'AKASHA_CONTRACT_PRESENT';
const ABSENT_NAME = 'AKASHA_CONTRACT_ABSENT';
const EMPTY_NAME = 'AKASHA_CONTRACT_EMPTY';
const PRESENT_VALUE = 'present-value';

export function runEnvironmentContract({
  createEnvironment,
}: {
  createEnvironment: ({ values }: { values: Record<string, string> }) => Environment;
}): void {
  it('returns the value of a name that is set', () => {
    const environment = createEnvironment({ values: { [PRESENT_NAME]: PRESENT_VALUE } });
    expect(environment.valueOf({ name: PRESENT_NAME })).toBe(PRESENT_VALUE);
  });

  it('returns null for a name that is not set', () => {
    const environment = createEnvironment({ values: { [PRESENT_NAME]: PRESENT_VALUE } });
    expect(environment.valueOf({ name: ABSENT_NAME })).toBeNull();
  });

  it('returns an empty string for a name set to empty', () => {
    const environment = createEnvironment({ values: { [EMPTY_NAME]: '' } });
    expect(environment.valueOf({ name: EMPTY_NAME })).toBe('');
  });
}
