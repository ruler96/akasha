import type { Pause, Repeat } from '@akasha/core';
import { nodePauseOf, nodeRepeatOf } from '../../src/adapters/node-adapters';

export function testPauseOf(): Pause {
  return nodePauseOf();
}

export function testRepeatOf(): Repeat {
  return nodeRepeatOf();
}
