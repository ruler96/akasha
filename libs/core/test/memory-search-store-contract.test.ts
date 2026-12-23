import { describeSearchStoreContract } from '../test-support/search-store-contract';
import { memorySearchStore } from '../test-support/memory-search-store';

describeSearchStoreContract({ name: 'memory', createStore: async () => memorySearchStore() });
