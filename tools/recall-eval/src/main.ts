import { errorMessageOf, runCommand } from './commands';

const FAILURE_EXIT_CODE = 1;

runCommand({ argv: process.argv.slice(2) })
  .then((output) => {
    process.stdout.write(`${output}\n`);
  })
  .catch((error: unknown) => {
    process.stderr.write(`${errorMessageOf({ error })}\n`);
    process.exit(FAILURE_EXIT_CODE);
  });
