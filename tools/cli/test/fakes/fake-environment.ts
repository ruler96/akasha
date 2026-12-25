import type { Environment } from '@akasha/core';

export function fakeEnvironmentOf({ values }: { values: Record<string, string> }): Environment {
  return {
    valueOf: ({ name }) => {
      const value = values[name];
      if (value === undefined) return null;
      return value;
    },
  };
}
