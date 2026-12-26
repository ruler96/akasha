import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';
import { tokenFailureOf } from '@akasha/core';
import { oauthClientOf, RATE_LIMIT_BACKOFF, withRateLimitRetry } from '@akasha/client';
import { mcpAnswerReaderOf } from './adapters/mcp-answer-adapters';
import { nodeEnvironmentOf, nodeFetcher, nodeRetryAdapters } from './adapters/node-adapters';
import { errorMessageOf, runCommand } from './commands';

const FAILURE_EXIT_CODE = 1;

runCommand({
  argv: process.argv.slice(2),
  fileSystem: nodeFileSystemOf(),
  loopbackListener: nodeLoopbackListener(),
  network: {
    environment: nodeEnvironmentOf(),
    fetcher: withRateLimitRetry({ ...nodeRetryAdapters(), backoff: RATE_LIMIT_BACKOFF, fetcher: nodeFetcher() }),
    clock: nodeRetryAdapters().clock,
    readAnswer: mcpAnswerReaderOf(),
    oauthClient: oauthClientOf({ tokenFailureOf }),
  },
})
  .then((output) => {
    process.stdout.write(`${output}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(`${errorMessageOf({ error })}\n`);
    process.exit(FAILURE_EXIT_CODE);
  });
