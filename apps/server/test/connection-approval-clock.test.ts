import { testEnvironment } from './adapters/test-worker';
import { SelectionOutcome } from '../src/connection-selection';
import { serverStoresOf } from '../src/adapters/server-stores';
import { AgentRole, ConnectionBoxMode, DATABASE_TRUE, Domain, Sensitivity, type BoxRecord } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { APPROVAL_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../src/constants';
import { ORIGIN_ADDRESS } from './client';
import { primaryOwner } from './owners';
import { testRandom } from './system-random';

const CLOCKED_AT_MILLISECONDS = Date.UTC(2026, 0, 1);
const GRANT_ID = 'clocked-approval-grant';
const RESTRICTED_BOX: BoxRecord = {
  id: 1,
  slug: 'restricted-box',
  name: 'Restricted box',
  description: null,
  domain: Domain.Home,
  sensitivity: Sensitivity.Personal,
  restricted: DATABASE_TRUE,
  archivedAt: null,
};

describe('a connection approval expires a fixed time after the injected clock reads', () => {
  it('stores the expiry from the clock, not from the wall clock', async () => {
    const capability = serverStoresOf({ env: testEnvironment }).connectionCapabilityOf({
      ownerId: primaryOwner().ownerId,
      grantId: GRANT_ID,
      origin: ORIGIN_ADDRESS,
      clock: { now: () => CLOCKED_AT_MILLISECONDS },
      random: testRandom,
    });
    const result = await capability.select({
      selection: { mode: ConnectionBoxMode.Selected, boxes: [RESTRICTED_BOX.slug] },
      foundBoxes: [RESTRICTED_BOX],
      role: AgentRole.Mentor,
    });
    expect(result.outcome).toBe(SelectionOutcome.ApprovalRequired);
    const row = await testEnvironment.DIRECTORY.prepare('SELECT expires_at AS expiresAt FROM box_approvals WHERE grant_id = ?')
      .bind(GRANT_ID)
      .first<{ expiresAt: string }>();
    expect(row?.expiresAt).toBe(new Date(CLOCKED_AT_MILLISECONDS + APPROVAL_TTL_SECONDS * MILLISECONDS_PER_SECOND).toISOString());
  });
});
