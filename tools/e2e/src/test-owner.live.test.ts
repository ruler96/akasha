import { describe, it } from 'vitest';
import {
  LIVE_CONFIRM_ENVIRONMENT,
  LIVE_ORIGIN_ENVIRONMENT,
  TEST_OWNER_INVITE_ENVIRONMENT,
  TEST_OWNER_TOKEN_FILE_ENVIRONMENT,
} from './constants';
import { createTestOwner } from './test-owner';
import { e2ePorts } from './e2e-ports';

const MISSING_ENVIRONMENT_MESSAGE = 'Environment variable missing';
const OUTSIDE_ORIGIN_MESSAGE = 'The invite is not on the confirmed origin';

function environmentOf({ name }: { name: string }): string {
  const value = process.env[name];
  if (value === undefined) throw new Error(MISSING_ENVIRONMENT_MESSAGE);
  return value;
}

const isLiveConfirmed =
  process.env[LIVE_ORIGIN_ENVIRONMENT] !== undefined && process.env[LIVE_CONFIRM_ENVIRONMENT] === process.env[LIVE_ORIGIN_ENVIRONMENT];

describe.skipIf(!isLiveConfirmed)('a test owner on a deployed server', () => {
  it('enrolls the passkey from a new-owner invite created right before this run and saves the owner access token to the token file', async () => {
    const origin = environmentOf({ name: LIVE_ORIGIN_ENVIRONMENT });
    const inviteAddress = environmentOf({ name: TEST_OWNER_INVITE_ENVIRONMENT });
    if (!inviteAddress.startsWith(origin)) throw new Error(OUTSIDE_ORIGIN_MESSAGE);
    await createTestOwner({ inviteAddress, tokenFile: environmentOf({ name: TEST_OWNER_TOKEN_FILE_ENVIRONMENT }), ports: e2ePorts });
  });
});
