import { systemClock } from '@akasha/core';
import { generateInviteToken, hashInviteToken } from '../src/invite-token';
import { inviteLink, inviteStatement, parseInviteArguments, publicOriginOf, wranglerExecuteArguments } from './invite-command';
import { testRandom } from '../test/system-random';
import { packageRunnerOf, textFileReaderOf } from './adapters/node-adapters';

const CONFIGURATION_PATH = 'wrangler.toml';
const packageRunner = packageRunnerOf();
const textFileReader = textFileReaderOf();

async function main(): Promise<void> {
  const { label, ownerId, isRemote, persistTo } = parseInviteArguments({ args: process.argv.slice(2) });
  const origin = publicOriginOf({ configuration: textFileReader.readText({ path: CONFIGURATION_PATH }), isRemote });
  const token = generateInviteToken({ random: testRandom });
  const statement = inviteStatement({
    tokenHash: await hashInviteToken({ token }),
    label,
    ownerId,
    createdAt: new Date(systemClock.now()),
  });
  packageRunner.runSync({ args: wranglerExecuteArguments({ statement, isRemote, persistTo }) });
  console.log(inviteLink({ origin, token }));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Invite creation failed');
  process.exitCode = 1;
});
