import { describe, it } from 'vitest';
import { TEST_OWNER_INVITE_ENVIRONMENT, TEST_OWNER_TOKEN_FILE_ENVIRONMENT } from './constants';
import { createTestOwner } from './test-owner';

const MISSING_ENVIRONMENT_MESSAGE = 'Environment variable missing';

function environmentOf({ name }: { name: string }): string {
  const value = process.env[name];
  if (value === undefined) throw new Error(MISSING_ENVIRONMENT_MESSAGE);
  return value;
}

describe.skipIf(process.env[TEST_OWNER_INVITE_ENVIRONMENT] === undefined)('a test owner on a deployed server', () => {
  it('enrolls the passkey from the invite and saves the owner access token to the token file', async () => {
    await createTestOwner({
      inviteAddress: environmentOf({ name: TEST_OWNER_INVITE_ENVIRONMENT }),
      tokenFile: environmentOf({ name: TEST_OWNER_TOKEN_FILE_ENVIRONMENT }),
    });
  });
});
