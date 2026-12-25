import { systemClock } from '@akasha/core';
import { main } from './run-main';

main({ clock: systemClock }).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
