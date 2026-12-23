import { describe } from 'vitest';
import { runRandomContract } from '../../../libs/core/test/contract/random-contract';
import { fakeRandom } from './fake-random';
import { systemRandom } from './adapters/random-adapter';

describe('fakeRandom', () => {
  runRandomContract({ createRandom: () => fakeRandom });
});

describe('systemRandom', () => {
  runRandomContract({ createRandom: systemRandom });
});
