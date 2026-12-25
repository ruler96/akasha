import { systemClock } from '@akasha/core';
import { testRandom } from '../test/system-random';
import { failureMessageOf } from './arguments';
import { createInviteLinkOf } from './invite-command';
import { serverConfigurationOf, serverDatabaseOf } from './adapters/server-tooling';

const INVITE_FAILED_MESSAGE = 'Invite creation failed';

const serverConfiguration = serverConfigurationOf();
const serverDatabase = serverDatabaseOf();

createInviteLinkOf({
  args: process.argv.slice(2),
  configuration: serverConfiguration,
  database: serverDatabase,
  random: testRandom,
  clock: systemClock,
})
  .then((link) => console.log(link))
  .catch((error: unknown) => {
    console.error(failureMessageOf({ error, fallback: INVITE_FAILED_MESSAGE }));
    process.exitCode = 1;
  });
