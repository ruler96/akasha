import {
  connectionBoxStateOf,
  redirectHostOf,
  type Connection,
  type GrantAdministration,
  type OAuthGrant,
  type OAuthProviderPort,
} from '@akasha/core';
import { CONNECTIONS_LIMIT, MILLISECONDS_PER_SECOND } from './constants';
import { boxesOfSelection, selectionOfGrant, type ConnectionSelectionStore } from './connection-selection';
import { clientNameOf, revokeGrantWithBoxes, roleOfGrant } from './grants';

async function grantsOf({ oauth, ownerId }: { oauth: OAuthProviderPort; ownerId: string }): Promise<OAuthGrant[]> {
  const { items } = await oauth.listUserGrants({ userId: ownerId, limit: CONNECTIONS_LIMIT });
  return items;
}

async function revokeAllFrom({
  oauth,
  selections,
  ownerId,
  cursor,
}: {
  oauth: OAuthProviderPort;
  selections: ConnectionSelectionStore;
  ownerId: string;
  cursor: string | undefined;
}): Promise<void> {
  const { items, cursor: nextCursor } = await oauth.listUserGrants({ userId: ownerId, limit: CONNECTIONS_LIMIT, cursor });
  await Promise.all(items.map((grant) => revokeGrantWithBoxes({ oauth, selections, grantId: grant.id, ownerId })));
  if (nextCursor === undefined) return;
  await revokeAllFrom({ oauth, selections, ownerId, cursor: nextCursor });
}

export function grantAdministrationOf({
  oauth,
  selections,
}: {
  oauth: OAuthProviderPort;
  selections: ConnectionSelectionStore;
}): GrantAdministration {
  return {
    async connectionsOf({ ownerId }): Promise<Connection[]> {
      const grants = await grantsOf({ oauth, ownerId });
      const storedSelections = await selections.listSelections({ ownerId });
      return Promise.all(
        grants.map(async (grant) => {
          const selection = selectionOfGrant({ selections: storedSelections, grantId: grant.id });
          return {
            grantId: grant.id,
            clientName: await clientNameOf({ oauth, clientId: grant.clientId }),
            clientId: grant.clientId,
            redirectHost: redirectHostOf({ redirectUri: grant.redirectUri }),
            role: roleOfGrant({ grant }),
            createdAt: new Date(grant.createdAt * MILLISECONDS_PER_SECOND).toISOString(),
            boxes: { state: connectionBoxStateOf({ selection }), boxes: boxesOfSelection({ selection }) },
          };
        }),
      );
    },
    async revokeConnection({ ownerId, grantId }): Promise<boolean> {
      const grants = await grantsOf({ oauth, ownerId });
      if (!grants.some((grant) => grant.id === grantId)) return false;
      await revokeGrantWithBoxes({ oauth, selections, grantId, ownerId });
      return true;
    },
    async revokeAllConnections({ ownerId }): Promise<void> {
      await revokeAllFrom({ oauth, selections, ownerId, cursor: undefined });
    },
  };
}
