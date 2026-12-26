import { fakeRecordDigest } from './fake-record-digest';
import { describe, expect, it } from 'vitest';
import { REHEARSAL_FAILED_MESSAGE, rehearseCutoverOf } from '../scripts/cutover-rehearse-command';
import { type ServerScriptPorts } from '../scripts/types/script-ports.types';
import { scriptFailureMessageOf } from '../scripts/server-harness';
import { ExportInputFile } from '../scripts/cutover-rehearse-input';
import v1ExportFixture from './fixtures/v1-export-marta.json';
import recordsText from './fixtures/v1-export-marta-cli/records.jsonl?raw';
import manifestText from './fixtures/v1-export-marta-cli/manifest.json?raw';

const EXPORT_FILE_PATH = '/exports/v1-export-marta.json';
const EXPORT_DIRECTORY_PATH = '/exports/v1-export-marta-cli';
const STATE_DIRECTORY = '/state/akasha-rehearse';
const FETCH_FAILURE = 'fetch refused';

type FileRunCall = { command: string; args: string[] };

function unexpectedCall(): never {
  throw new Error('Unexpected port call');
}

function portsOf({ isDirectory, textOf }: { isDirectory: boolean; textOf: (path: string) => string }): {
  ports: ServerScriptPorts;
  runCalls: FileRunCall[];
} {
  const runCalls: FileRunCall[] = [];
  const ports: ServerScriptPorts = {
    httpFetch: unexpectedCall,
    deadline: { signalAfter: unexpectedCall },
    pause: unexpectedCall,
    stopwatch: { monotonicMilliseconds: unexpectedCall },
    fileRunner: {
      run: ({ command, args }) => {
        runCalls.push({ command, args });
        return Promise.reject(Object.assign(new Error(FETCH_FAILURE), { stdout: '', stderr: '' }));
      },
    },
    freePort: unexpectedCall,
    devServers: { start: unexpectedCall },
    digest: fakeRecordDigest,
    files: {
      namesIn: unexpectedCall,
      textOf: ({ path }) => textOf(path),
      isDirectory: () => isDirectory,
      makeTemporaryDirectory: () => STATE_DIRECTORY,
      openReadOnlyDatabase: unexpectedCall,
    },
    rehearsalRepositoryOf: unexpectedCall,
  };
  return { ports, runCalls };
}

describe('cutover rehearsal command', () => {
  it('names a failure by its message, and gives anything that is not an error the generic message', () => {
    expect(scriptFailureMessageOf({ error: new Error('boom'), fallback: REHEARSAL_FAILED_MESSAGE })).toBe('boom');
    expect(scriptFailureMessageOf({ error: 'boom', fallback: REHEARSAL_FAILED_MESSAGE })).toBe('Rehearsal failed');
  });

  it('refuses a run without the export flag with the usage message', async () => {
    const { ports, runCalls } = portsOf({ isDirectory: false, textOf: unexpectedCall });
    await expect(rehearseCutoverOf({ args: [], ports })).rejects.toThrow('Usage: pnpm cutover:rehearse --export');
    expect(runCalls).toEqual([]);
  });

  it('reads a JSON export file as records and stops at the first git command when it fails', async () => {
    const { ports, runCalls } = portsOf({ isDirectory: false, textOf: () => JSON.stringify(v1ExportFixture) });
    await expect(rehearseCutoverOf({ args: ['--export', EXPORT_FILE_PATH], ports })).rejects.toThrow(
      `git fetch of origin/main failed: ${FETCH_FAILURE}`,
    );
    expect(runCalls).toEqual([{ command: 'git', args: ['fetch', 'origin', 'main'] }]);
  });

  it('reads an export directory through its manifest when the records match it', async () => {
    const { ports, runCalls } = portsOf({
      isDirectory: true,
      textOf: (path) => (path.endsWith(ExportInputFile.Records) ? recordsText : manifestText),
    });
    await expect(rehearseCutoverOf({ args: ['--export', EXPORT_DIRECTORY_PATH], ports })).rejects.toThrow(
      'git fetch of origin/main failed',
    );
    expect(runCalls).toHaveLength(1);
  });

  it('refuses an export directory whose records differ from the manifest', async () => {
    const { ports, runCalls } = portsOf({
      isDirectory: true,
      textOf: (path) => (path.endsWith(ExportInputFile.Records) ? `${recordsText} ` : manifestText),
    });
    await expect(rehearseCutoverOf({ args: ['--export', EXPORT_DIRECTORY_PATH], ports })).rejects.toThrow(
      'The export records do not match the manifest',
    );
    expect(runCalls).toEqual([]);
  });
});
