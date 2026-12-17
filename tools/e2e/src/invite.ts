import { generateInviteToken, hashInviteToken } from '../../../apps/server/src/invite-token';
import { inviteLink, inviteStatement, wranglerExecuteArguments } from '../../../apps/server/scripts/invite-command';
import { SERVER_ORIGIN } from './constants';
import { runWrangler } from './server';

export async function createInvite({ directory, label }: { directory: string; label: string }): Promise<string> {
  const token = generateInviteToken();
  const statement = inviteStatement({ tokenHash: await hashInviteToken({ token }), label, ownerId: null, createdAt: new Date() });
  const [, , ...args] = wranglerExecuteArguments({ statement, isRemote: false });
  runWrangler({ args, directory });
  return inviteLink({ origin: SERVER_ORIGIN, token });
}
