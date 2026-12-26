import { testEnvironment } from './adapters/test-worker';
import { serverStoresOf } from '../src/adapters/server-stores';
import { DEFAULT_IGNORED_CHUNK_KINDS, DEFAULT_OWNER_EDGE_CEILING, DEFAULT_RELATIONSHIP_REVIEW, type AgentRole } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { PROTOCOL_HEADERS, readProtocolBody, RESOURCE_ADDRESS, type ProtocolResponse } from './client';
import { TEST_USER_LOCALE, type TestOwner } from './owners';
import { testRandom } from './system-random';

const GRANT_CLIENT_ID = 'grant-test-client';

export async function callToolWithGrant({
  owner,
  role,
  allowedBoxes,
  name,
  args,
}: {
  owner: TestOwner;
  role: AgentRole;
  allowedBoxes: string[] | null;
  name: string;
  args: Record<string, unknown>;
}): Promise<ProtocolResponse> {
  const brain = testEnvironment.BRAIN.get(testEnvironment.BRAIN.idFromName(owner.ownerId));
  const request = new Request(RESOURCE_ADDRESS, {
    method: 'POST',
    headers: PROTOCOL_HEADERS,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
  });
  const connection = serverStoresOf({ env: testEnvironment }).connectionCapabilityOf({
    ownerId: owner.ownerId,
    grantId: crypto.randomUUID(),
    origin: new URL(testEnvironment.PUBLIC_ORIGIN).origin,
    clock: systemClock,
  });
  const grant = { role, clientId: GRANT_CLIENT_ID, allowedBoxes, isSetupNeeded: false };
  const response = await brain.serveMcp({
    request,
    grant,
    account: null,
    connection,
    ownerId: owner.ownerId,
    userLocale: TEST_USER_LOCALE,
    edgeCeiling: DEFAULT_OWNER_EDGE_CEILING,
    relationshipReview: DEFAULT_RELATIONSHIP_REVIEW,
    ignoredChunkKinds: DEFAULT_IGNORED_CHUNK_KINDS,
  });
  return readProtocolBody(response);
}
