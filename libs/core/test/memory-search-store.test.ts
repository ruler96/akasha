import { describeSearchStoreContract, memorySearchStore } from '../test-support';

describeSearchStoreContract({ name: 'memory', createStore: async () => memorySearchStore() });
