import { failureMessageOf } from './arguments';
import { serverRecordDigest } from '../src/adapters/record-digest';
import { createInviteLinkOf } from './invite-command';
import { systemRandomOf } from './adapters/node-adapters';
import { systemClockOf } from './adapters/system-clock-adapter';
import { serverConfigurationOf, serverDatabaseOf } from './adapters/server-tooling';

const INVITE_FAILED_MESSAGE = 'Invite creation failed';

const serverConfiguration = serverConfigurationOf();
const serverDatabase = serverDatabaseOf();

createInviteLinkOf({
  args: process.argv.slice(2),
  configuration: serverConfiguration,
  database: serverDatabase,
  random: systemRandomOf(),
  clock: systemClockOf(),
  digest: serverRecordDigest,
})
  .then((link) => console.log(link))
  .catch((error: unknown) => {
    console.error(failureMessageOf({ error, fallback: INVITE_FAILED_MESSAGE }));
    process.exitCode = 1;
  });
