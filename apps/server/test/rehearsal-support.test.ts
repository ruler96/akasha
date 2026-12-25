import { describe, expect, it } from 'vitest';
import { exportRecordsOf, runCommand } from '../scripts/rehearsal-support';
import { ExportInputFile, manifestOf } from '../scripts/cutover-rehearse-input';
import v1ExportFixture from './fixtures/v1-export-marta.json';
import recordsText from './fixtures/v1-export-marta-cli/records.jsonl?raw';
import manifestText from './fixtures/v1-export-marta-cli/manifest.json?raw';
import { commandFailureOf, fileSystemOf, fixedHasherOf, recordingCommandRunnerOf } from './rehearsal-fakes';

const EXPORT_DIRECTORY = '/export';
const EXPORT_FILE = '/export.json';
const COMMAND_DIRECTORY = '/work';
const recordsEntry = manifestOf({ text: manifestText }).files.find((file) => file.path === ExportInputFile.Records);
const MANIFEST_DIGEST = recordsEntry === undefined ? '' : recordsEntry.sha256;

function directoryFilesOf({ records }: { records: string }): Record<string, string> {
  return { [`${EXPORT_DIRECTORY}/${ExportInputFile.Records}`]: records, [`${EXPORT_DIRECTORY}/${ExportInputFile.Manifest}`]: manifestText };
}

describe('the records of an export', () => {
  it('reads a single json file of records', () => {
    const files = { [EXPORT_FILE]: JSON.stringify(v1ExportFixture) };
    const records = exportRecordsOf({
      exportPath: EXPORT_FILE,
      fileSystem: fileSystemOf({ files }),
      hasher: fixedHasherOf({ digest: MANIFEST_DIGEST }),
    });
    expect(records).toEqual(v1ExportFixture);
  });

  it('reads an export directory whose records match the manifest', () => {
    const records = exportRecordsOf({
      exportPath: EXPORT_DIRECTORY,
      fileSystem: fileSystemOf({ files: directoryFilesOf({ records: recordsText }) }),
      hasher: fixedHasherOf({ digest: MANIFEST_DIGEST }),
    });
    expect(records).toEqual(v1ExportFixture);
  });

  it('refuses a records file whose digest differs from the manifest', () => {
    expect(() =>
      exportRecordsOf({
        exportPath: EXPORT_DIRECTORY,
        fileSystem: fileSystemOf({ files: directoryFilesOf({ records: recordsText }) }),
        hasher: fixedHasherOf({ digest: 'different' }),
      }),
    ).toThrow('The export records do not match the manifest');
  });
});

describe('running a command', () => {
  it('runs the command in its directory', async () => {
    const { commandRunner, calls } = recordingCommandRunnerOf({ failingCommand: null });
    await runCommand({ commandRunner, command: 'git', args: ['status'], directory: COMMAND_DIRECTORY, failure: 'unused' });
    expect(calls).toEqual([{ command: 'git', args: ['status'], directory: COMMAND_DIRECTORY }]);
  });

  it('reports the failure with the output of the command', async () => {
    const commandRunner = {
      run: async () => {
        throw commandFailureOf({ message: 'boom', stdout: 'out', stderr: 'err' });
      },
    };
    await expect(
      runCommand({ commandRunner, command: 'git', args: [], directory: COMMAND_DIRECTORY, failure: 'git failed' }),
    ).rejects.toThrow('git failed: boom\nout\nerr');
  });
});
