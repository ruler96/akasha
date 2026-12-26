import type { Pause } from '@akasha/core';
import { nodePauseOf } from '../../src/adapters/node-adapters';

export function testPauseOf(): Pause {
  return nodePauseOf();
}
