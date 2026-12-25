import type { CapabilityUseCases } from './server-stores';
import { connectionSelectingOf } from './connection-selecting';
import { grantAdministrationOf } from './grant-administration';

export const capabilityUseCases: CapabilityUseCases = { grantAdministrationOf, connectionSelectingOf };
