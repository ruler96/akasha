import { systemEnvironment } from './adapters/node-adapters';
import { runCommand } from './commands';

const FAILURE_EXIT_CODE = 1;

runCommand({ argv: process.argv.slice(2), environment: systemEnvironment() })
  .then((output) => {
    if (output !== null) process.stdout.write(`${output}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(FAILURE_EXIT_CODE);
  });
