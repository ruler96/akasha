import { describe, expect, it } from 'vitest';
import { AgentRole, ConnectionBoxMode, ConnectionBoxState, type OAuthGrant } from '@akasha/core';
import { listConnectionsOf } from '../src/account-connections';
import { type ConnectionListingPort } from '../src/types/account-connections.types';
import { type GrantSelection } from '../src/types/connection-selection.types';

const CREATED_AT_SECONDS = 1000;

function grantOf({ id, redirectUri }: { id: string; redirectUri?: string }): OAuthGrant {
  return { id, clientId: `client-${id}`, metadata: { role: AgentRole.Mentor }, createdAt: CREATED_AT_SECONDS, redirectUri };
}

function fakeListingOf({ grants, selections }: { grants: OAuthGrant[]; selections: GrantSelection[] }): ConnectionListingPort {
  return {
    connectionRecords: async () => grants.map((grant) => ({ grant, clientName: `Cliente ${grant.id}` })),
    grantSelections: async () => selections,
  };
}

describe('listConnectionsOf', () => {
  it('maps role, box state, redirect host and creation time of each grant', async () => {
    const grant = grantOf({ id: 'g1', redirectUri: 'https://app.example.com/callback' });
    const account = fakeListingOf({
      grants: [grant],
      selections: [{ grantId: 'g1', selection: { mode: ConnectionBoxMode.Selected, boxes: ['diario', 'trabalho'] } }],
    });
    expect(await listConnectionsOf({ account })).toEqual([
      {
        grantId: 'g1',
        clientName: 'Cliente g1',
        clientId: 'client-g1',
        redirectHost: 'app.example.com',
        role: AgentRole.Mentor,
        createdAt: new Date(CREATED_AT_SECONDS * 1000).toISOString(),
        boxes: { state: ConnectionBoxState.Selected, boxes: ['diario', 'trabalho'] },
      },
    ]);
  });

  it('reports an unanswered state with no boxes when the grant has no selection', async () => {
    const account = fakeListingOf({ grants: [grantOf({ id: 'g2' })], selections: [] });
    const [connection] = await listConnectionsOf({ account });
    expect(connection?.boxes).toEqual({ state: ConnectionBoxState.Unanswered, boxes: [] });
    expect(connection?.redirectHost).toBeNull();
  });
});
