import { describe } from 'vitest';
import { runGraphReadModelContract } from './contract/graph-read-model-contract';
import { memoryGraphStore } from './memory-graph-store';

describe('memoryGraphStore', () => {
  runGraphReadModelContract({ createStore: async () => memoryGraphStore() });
});
