import { describe } from 'vitest';
import { constantOwnerIgnoredChunkKindsOf } from '../src/owner-ignored-chunk-kinds';
import { describeOwnerIgnoredChunkKindsContract } from './contract/owner-ignored-chunk-kinds-contract';

describe('constant owner ignored chunk kinds', () => {
  describeOwnerIgnoredChunkKindsContract({ policyOf: ({ ignoredKinds }) => constantOwnerIgnoredChunkKindsOf({ ignoredKinds }) });
});
