import { preparationInstanceNameOf } from '@akasha/core';
import { oauthServerOf } from '../../src/adapters/oauth-adapter';
import { systemPause } from '../../src/adapters/pause-adapter';
import { serverStoresOf } from '../../src/adapters/server-stores';
import type { ServerComposition } from '../server-composition-port';
import { createTestExecutionContext, testEnvironment } from './test-worker';

export function serverCompositionOf(): ServerComposition {
  return {
    pause: systemPause,
    oauthServerOf: (input) => oauthServerOf({ env: testEnvironment, executionContext: createTestExecutionContext(), ...input }),
    connectionCapabilityOf: (input) =>
      serverStoresOf({ env: testEnvironment, instanceNameOf: preparationInstanceNameOf }).connectionCapabilityOf(input),
  };
}
