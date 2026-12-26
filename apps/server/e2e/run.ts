import { systemClock } from '@akasha/clock-adapters';
import { freePortFinderOf } from '@akasha/free-port';
import { rowsMediaInspectionOf } from './adapters/rows-media-inspection';
import { httpFetchOf, pauseOf } from './adapters/node-adapters';
import { main } from './scenarios';

const [port, inspectorPort] = (await freePortFinderOf().freePorts({ count: 2 })) as [number, number];
const fetcher = httpFetchOf();
const origin = `http://localhost:${port}`;
const ports = {
  fetcher,
  pause: pauseOf(),
  clock: systemClock,
  origin,
  port,
  inspectorPort,
  mediaInspection: rowsMediaInspectionOf({ fetcher, origin }),
};

main({ ports }).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
