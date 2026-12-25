import { freePortFinderOf } from '@akasha/free-port';
import { FAILING_EXIT_CODE, rehearsalFailureMessageOf, rehearseCutoverOf } from './cutover-rehearse-command';
import { serverRecordDigest } from '../src/adapters/record-digest';
import { devServerLauncherOf } from './adapters/dev-server-adapters';
import { rehearsalFilesOf } from './adapters/rehearsal-files-adapters';
import { deadlineOf, fileRunnerOf, httpFetchOf, pauseOf, stopwatchOf } from './adapters/node-adapters';

const freePortFinder = freePortFinderOf();

rehearseCutoverOf({
  args: process.argv.slice(2),
  ports: {
    httpFetch: httpFetchOf(),
    deadline: deadlineOf(),
    pause: pauseOf(),
    stopwatch: stopwatchOf(),
    fileRunner: fileRunnerOf(),
    freePort: () => freePortFinder.freePort(),
    devServers: devServerLauncherOf(),
    files: rehearsalFilesOf(),
    digest: serverRecordDigest,
  },
})
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    console.error(rehearsalFailureMessageOf({ error }));
    process.exitCode = FAILING_EXIT_CODE;
  });
