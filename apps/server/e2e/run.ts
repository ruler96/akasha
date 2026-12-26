import { systemClock } from '@akasha/core';
import { freePortFinderOf } from '@akasha/free-port';
import { rowsMediaInspectionOf } from './adapters/rows-media-inspection';
import { devServerOf } from './adapters/dev-server-adapter';
import { httpFetchOf, pauseOf } from './adapters/node-adapters';
import { main } from './scenarios';
import { resolve } from 'node:path';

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
  devServer: devServerOf({ directory: resolve(import.meta.dirname, '..') }),
};

main({ ports }).catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
