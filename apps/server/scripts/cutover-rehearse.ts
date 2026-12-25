import { failureMessageOf } from './arguments';
import { runCutoverRehearse } from './cutover-rehearse-run';
import { databaseOpenerOf, commandRunnerOf, hasherOf, scriptFileSystemOf, serverSpawnerOf } from './adapters/system-adapters';
import { deadlineOf, httpFetchOf, pauseOf, stopwatchOf } from './adapters/node-adapters';
import { freePortFinderOf } from '@akasha/free-port';

const REHEARSAL_FAILED_MESSAGE = 'Rehearsal failed';

runCutoverRehearse({
  args: process.argv.slice(2),
  commandRunner: commandRunnerOf(),
  serverSpawner: serverSpawnerOf(),
  fileSystem: scriptFileSystemOf(),
  hasher: hasherOf(),
  databaseOpener: databaseOpenerOf(),
  httpFetch: httpFetchOf(),
  deadline: deadlineOf(),
  pause: pauseOf(),
  stopwatch: stopwatchOf(),
  freePortFinder: freePortFinderOf(),
}).catch((error: unknown) => {
  console.error(failureMessageOf({ error, fallback: REHEARSAL_FAILED_MESSAGE }));
  process.exitCode = 1;
});
