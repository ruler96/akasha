import { testEnvironment } from './adapters/test-worker';
import { serverPortsOf } from '../src/index';
import { ConnectionBoxMode, DATABASE_TRUE, Domain, Sensitivity, type BoxRecord } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { ORIGIN_ADDRESS } from './client';
import { primaryOwner } from './owners';
import { testPortsOf } from './test-ports';

const CREATED_AT = new Date(Date.UTC(2026, 0, 1)).toISOString();
const EXPIRES_AT = new Date(Date.UTC(2030, 0, 1)).toISOString();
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

describe('a connection approval stores the instants its caller passes', () => {
  it('stores the expiry the caller passes, not one derived from a clock', async () => {
    const capability = serverPortsOf({ env: testEnvironment }).stores.connectionCapabilityOf({
      ownerId: primaryOwner().ownerId,
      grantId: GRANT_ID,
      origin: ORIGIN_ADDRESS,
    });
    await capability.requestApproval({
      id: APPROVAL_ID,
      selection: { mode: ConnectionBoxMode.Selected, boxes: [RESTRICTED_BOX.slug] },
      at: CREATED_AT,
      expiresAt: EXPIRES_AT,
    });
    const expiresAt = await testPortsOf().directoryInspection.approvalExpiry({ grantId: GRANT_ID });
    expect(expiresAt).toBe(EXPIRES_AT);
  });
});
