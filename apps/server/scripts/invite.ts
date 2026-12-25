import { systemClock } from '@akasha/core';
import { generateInviteToken, hashInviteToken } from '../src/invite-token';
import { inviteLink, inviteStatement, parseInviteArguments, publicOriginOf } from './invite-command';
import { testRandom } from '../test/system-random';
import { serverConfigurationOf, serverDatabaseOf } from './adapters/server-tooling';

const serverConfiguration = serverConfigurationOf();
const serverDatabase = serverDatabaseOf();

async function main(): Promise<void> {
  const { label, ownerId, isRemote, persistTo } = parseInviteArguments({ args: process.argv.slice(2) });
  const origin = publicOriginOf({ configuration: serverConfiguration.readText(), isRemote });
  const token = generateInviteToken({ random: testRandom });
  const statement = inviteStatement({
    tokenHash: await hashInviteToken({ token }),
    label,
    ownerId,
    createdAt: new Date(systemClock.now()),
  });
  serverDatabase.execute({ statement, isRemote, persistTo });
  console.log(inviteLink({ origin, token }));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Invite creation failed');
  process.exitCode = 1;
});
