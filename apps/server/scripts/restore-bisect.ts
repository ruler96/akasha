import { freePortFinderOf } from '@akasha/free-port';
import { BISECT_FAILED_MESSAGE, FAILING_EXIT_CODE, restoreBisectOf } from './restore-bisect-command';
import { scriptFailureMessageOf } from './server-harness';
import { serverRecordDigest } from '../src/adapters/record-digest';
import { deadlineOf, fileRunnerOf, httpFetchOf, pauseOf, stopwatchOf } from './adapters/node-adapters';
import { devServerLauncherOf } from './adapters/dev-server-adapters';
import { rehearsalFilesOf } from './adapters/rehearsal-files-adapters';
import { sqlRehearsalRepository } from './adapters/rehearsal-repository-adapters';

const freePortFinder = freePortFinderOf();

restoreBisectOf({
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
    rehearsalRepositoryOf: (database) => sqlRehearsalRepository({ database: database.sql }),
    digest: serverRecordDigest,
  },
}).catch((error: unknown) => {
  console.error(scriptFailureMessageOf({ error, fallback: BISECT_FAILED_MESSAGE }));
  process.exitCode = FAILING_EXIT_CODE;
});
