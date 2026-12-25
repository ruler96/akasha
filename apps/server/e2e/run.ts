import { systemClock } from '@akasha/core';
import { runE2e } from './run-e2e';

runE2e({ clock: systemClock }).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
