import { environmentOf, httpFetchOf } from './adapters/node-adapters';
import { serverConfigurationOf } from './adapters/server-tooling';
import { failureMessageOf } from './arguments';
import { ownerDeletionTextOf } from './delete-owner-command';

const OWNER_DELETION_FAILED_MESSAGE = 'Owner deletion failed';

const httpFetch = httpFetchOf();
const environment = environmentOf();
const serverConfiguration = serverConfigurationOf();

ownerDeletionTextOf({ args: process.argv.slice(2), httpFetch, environment, serverConfiguration })
  .then((text) => console.log(text))
  .catch((error: unknown) => {
    console.error(failureMessageOf({ error, fallback: OWNER_DELETION_FAILED_MESSAGE }));
    process.exitCode = 1;
  });
