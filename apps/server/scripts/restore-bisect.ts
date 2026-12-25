import { freePortFinderOf } from '@akasha/free-port';
import { failureMessageOf } from './arguments';
import { runRestoreBisect } from './restore-bisect-run';
import { commandRunnerOf, hasherOf, scriptFileSystemOf, serverSpawnerOf } from './adapters/system-adapters';
import { deadlineOf, httpFetchOf, pauseOf } from './adapters/node-adapters';

const BISECT_FAILED_MESSAGE = 'Bisect failed';

runRestoreBisect({
  args: process.argv.slice(2),
  commandRunner: commandRunnerOf(),
  serverSpawner: serverSpawnerOf(),
  fileSystem: scriptFileSystemOf(),
  hasher: hasherOf(),
  httpFetch: httpFetchOf(),
  deadline: deadlineOf(),
  pause: pauseOf(),
  freePortFinder: freePortFinderOf(),
}).catch((error: unknown) => {
  console.error(failureMessageOf({ error, fallback: BISECT_FAILED_MESSAGE }));
  process.exitCode = 1;
});
