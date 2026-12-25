import { describeBrainConnectionContract } from './brain-connection-contract';
import { createFakeBrainConnection } from './fake-brain-connection';

describeBrainConnectionContract({ name: 'fake brain connection', connectionOf: createFakeBrainConnection });
