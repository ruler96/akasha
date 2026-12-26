import { type AccountCapabilityPort } from './capabilities.types';

export type ConnectionListingPort = Pick<AccountCapabilityPort, 'connectionRecords' | 'grantSelections'>;
