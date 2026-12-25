import { runToolLimitsProbe } from './tool-limits-probe-checks';

runToolLimitsProbe().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
