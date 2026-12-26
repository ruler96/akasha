import { runToolLimits } from './tool-limits-checks';

runToolLimits().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
