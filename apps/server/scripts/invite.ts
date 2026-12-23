import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { systemClock } from '@akasha/core';
import { generateInviteToken, hashInviteToken } from '../src/invite-token';
import { inviteLink, inviteStatement, parseInviteArguments, publicOriginOf, wranglerExecuteArguments } from './invite-command';
import { testRandom } from '../test/system-random';

const CONFIGURATION_PATH = 'wrangler.toml';
const PACKAGE_RUNNER = 'pnpm';

async function main(): Promise<void> {
  const { label, ownerId, isRemote, persistTo } = parseInviteArguments({ args: process.argv.slice(2) });
  const origin = publicOriginOf({ configuration: readFileSync(CONFIGURATION_PATH, 'utf8'), isRemote });
  const token = generateInviteToken({ random: testRandom });
  const statement = inviteStatement({
    tokenHash: await hashInviteToken({ token }),
    label,
    ownerId,
    createdAt: new Date(systemClock.now()),
  });
  execFileSync(PACKAGE_RUNNER, wranglerExecuteArguments({ statement, isRemote, persistTo }), { stdio: ['ignore', 'ignore', 'inherit'] });
  console.log(inviteLink({ origin, token }));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Invite creation failed');
  process.exitCode = 1;
});
