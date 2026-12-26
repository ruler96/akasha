import { boxesOfSelection, selectionOfGrant } from './connection-selection';
import { connectionBoxStateOf } from '@akasha/core';
import { MILLISECONDS_PER_SECOND } from './constants';
import { type Connection } from './types/capabilities.types';
import { type ConnectionListingPort } from './types/account-connections.types';
import { roleOfGrant } from './grants';
import { redirectHostOf } from './redirect-confirmation';

export async function listConnectionsOf({ account }: { account: ConnectionListingPort }): Promise<Connection[]> {
  const [records, selections] = await Promise.all([account.connectionRecords(), account.grantSelections()]);
  return records.map(({ grant, clientName }) => {
    const selection = selectionOfGrant({ selections, grantId: grant.id });
    return {
      grantId: grant.id,
      clientName,
      clientId: grant.clientId,
      redirectHost: redirectHostOf({ redirectUri: grant.redirectUri }),
      role: roleOfGrant({ grant }),
      createdAt: new Date(grant.createdAt * MILLISECONDS_PER_SECOND).toISOString(),
      boxes: { state: connectionBoxStateOf({ selection }), boxes: boxesOfSelection({ selection }) },
    };
  });
}
