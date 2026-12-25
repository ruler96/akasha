import { systemClock } from '@akasha/core';
import { freePortFinderOf } from '@akasha/free-port';
import { httpFetchOf, pauseOf } from './adapters/node-adapters';
import { main } from './scenarios';

const [port, inspectorPort] = (await freePortFinderOf().freePorts({ count: 2 })) as [number, number];
const ports = { fetcher: httpFetchOf(), pause: pauseOf(), clock: systemClock, origin: `http://localhost:${port}`, port, inspectorPort };

main({ ports }).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
