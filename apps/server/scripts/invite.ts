import { failureMessageOf } from './arguments';
import { createInviteLinkOf } from './invite-command';
import { systemRandomOf } from './adapters/node-adapters';
import { systemClockOf } from './adapters/system-clock-adapter';
import { serverConfigurationOf, serverDatabaseOf, serverInviteRepositoryOf } from './adapters/server-tooling';
import { serverRecordDigest } from '../src/adapters/record-digest';

const INVITE_FAILED_MESSAGE = 'Invite creation failed';

const serverConfiguration = serverConfigurationOf();
const serverDatabase = serverDatabaseOf();

createInviteLinkOf({
  args: process.argv.slice(2),
  configuration: serverConfiguration,
  inviteRepositoryOf: (target) => serverInviteRepositoryOf({ database: serverDatabase, ...target }),
  random: systemRandomOf(),
  clock: systemClockOf(),
  digest: serverRecordDigest,
})
  .then((link) => console.log(link))
  .catch((error: unknown) => {
    console.error(failureMessageOf({ error, fallback: INVITE_FAILED_MESSAGE }));
    process.exitCode = 1;
  });
