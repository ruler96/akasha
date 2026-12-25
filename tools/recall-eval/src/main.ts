import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';
import { errorMessageOf, runCommand } from './commands';

const FAILURE_EXIT_CODE = 1;

runCommand({ argv: process.argv.slice(2), fileSystem: nodeFileSystemOf(), loopbackListener: nodeLoopbackListener() })
  .then((output) => {
    process.stdout.write(`${output}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(`${errorMessageOf({ error })}\n`);
    process.exit(FAILURE_EXIT_CODE);
  });
