import { systemClock } from '@akasha/core';
import { failureMessageOf } from './arguments';
import { issueLocalTokenOf } from './token-local-command';
import { httpFetchOf, systemRandomOf, textDigestOf } from './adapters/node-adapters';
import { serverDatabaseOf } from './adapters/server-tooling';

const TOKEN_FAILED_MESSAGE = 'Token issue failed';
const JSON_INDENT = 2;

const httpFetch = httpFetchOf();
const database = serverDatabaseOf();
const random = systemRandomOf();
const digest = textDigestOf();

issueLocalTokenOf({ args: process.argv.slice(2), ports: { httpFetch, database, random, digest, clock: systemClock } })
  .then((issued) => console.log(JSON.stringify(issued, null, JSON_INDENT)))
  .catch((error: unknown) => {
    console.error(failureMessageOf({ error, fallback: TOKEN_FAILED_MESSAGE }));
    process.exitCode = 1;
  });
