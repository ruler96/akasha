import { afterEach, describe, vi } from 'vitest';
import { runEnvironmentContract } from '../../../libs/core/test/contract/environment-contract';
import { fakeEnvironmentOf } from '../test/fakes/fake-environment';
import { nodeEnvironmentOf } from './adapters/node-adapters';

describe('fakeEnvironmentOf', () => {
  runEnvironmentContract({ createEnvironment: fakeEnvironmentOf });
});

describe('nodeEnvironmentOf', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  runEnvironmentContract({
    createEnvironment: ({ values }) => {
      Object.entries(values).forEach(([name, value]) => vi.stubEnv(name, value));
      return nodeEnvironmentOf();
    },
  });
});
