import { testEnvironment } from './adapters/test-worker';
import { serverPortsOf } from '../src/index';
import { ConnectionBoxMode, DATABASE_TRUE, Domain, Sensitivity, type BoxRecord } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { APPROVAL_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../src/constants';
import { ORIGIN_ADDRESS } from './client';
import { primaryOwner } from './owners';
import { testPortsOf } from './test-ports';

const CLOCKED_AT_MILLISECONDS = Date.UTC(2026, 0, 1);
const APPROVAL_ID = 'clocked-approval-id';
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
    const capability = serverPortsOf({ env: testEnvironment }).stores.connectionCapabilityOf({
      ownerId: primaryOwner().ownerId,
      grantId: GRANT_ID,
      origin: ORIGIN_ADDRESS,
      clock: { now: () => CLOCKED_AT_MILLISECONDS },
    });
    await capability.requestApproval({ id: APPROVAL_ID, selection: { mode: ConnectionBoxMode.Selected, boxes: [RESTRICTED_BOX.slug] } });
    const expiresAt = await testPortsOf().directoryInspection.approvalExpiry({ grantId: GRANT_ID });
    expect(expiresAt).toBe(new Date(CLOCKED_AT_MILLISECONDS + APPROVAL_TTL_SECONDS * MILLISECONDS_PER_SECOND).toISOString());
  });
});
