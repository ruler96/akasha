import { failureMessageOf } from './arguments';
import { issueLocalTokenOf } from './token-local-command';
import { httpFetchOf, passkeyAuthenticatorFactoryOf, systemRandomOf } from './adapters/node-adapters';
import { systemClockOf } from './adapters/system-clock-adapter';
import { serverDatabaseOf, serverLocalOwnerRepositoryOf } from './adapters/server-tooling';
import { serverRecordDigest } from '../src/adapters/record-digest';

const TOKEN_FAILED_MESSAGE = 'Token issue failed';
const JSON_INDENT = 2;

const httpFetch = httpFetchOf();
const database = serverDatabaseOf();
const random = systemRandomOf();

issueLocalTokenOf({
  args: process.argv.slice(2),
  ports: {
    httpFetch,
    localOwnerRepositoryOf: ({ persistTo }) => serverLocalOwnerRepositoryOf({ database, persistTo }),
    random,
    digest: serverRecordDigest,
    clock: systemClockOf(),
    authenticators: passkeyAuthenticatorFactoryOf(),
  },
})
  .then((issued) => console.log(JSON.stringify(issued, null, JSON_INDENT)))
  .catch((error: unknown) => {
    console.error(failureMessageOf({ error, fallback: TOKEN_FAILED_MESSAGE }));
    process.exitCode = 1;
  });
