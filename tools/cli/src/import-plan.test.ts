import { FILE_MODE, OutputTextKey, SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { beforeEach, describe, expect, it } from 'vitest';
import { CommandFailure } from './command-failure';
import { ImportPlanFailure, readPlan, readUtf8File } from './import-plan';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';

const SMALL_CAP_BYTES = 8;
const DIRECTORY = '/akasha-plan';
const PROSE = 'Helena é sócia da Brisa Tecnologia desde 2024.';
const JSON_BODY = JSON.stringify({ text: 'S\\u00f3cia da Brisa' });

let fileSystem: FileSystem;

beforeEach(async () => {
  fileSystem = createFakeFileSystem({ clock: systemClock.now });
  await fileSystem.makeDirectory({ path: DIRECTORY, mode: null });
});

async function writeTextOf({ path, text }: { path: string; text: string }): Promise<void> {
  await fileSystem.writeText({
    path,
    text,
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

async function planWithFileOf({ fileName, content }: { fileName: string; content: string }): Promise<string> {
  await writeTextOf({ path: `${DIRECTORY}/${fileName}`, text: content });
  const planPath = `${DIRECTORY}/plan.jsonl`;
  await writeTextOf({ path: planPath, text: `${JSON.stringify({ externalReference: 'ref-1', path: fileName })}\n` });
  return planPath;
}

async function problemKeysOf({ planPath }: { planPath: string }): Promise<OutputTextKey[]> {
  const failure = await readPlan({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST }).catch((error: unknown) => error);
  if (!(failure instanceof ImportPlanFailure)) return [];
  return failure.problems.flatMap(({ reason }) => (reason instanceof CommandFailure ? [reason.key] : []));
}

describe('readUtf8File', () => {
  it('refuses a file over the import read cap before reading it into memory', async () => {
    const path = `${DIRECTORY}/plan.txt`;
    await writeTextOf({ path, text: 'x'.repeat(SMALL_CAP_BYTES + 1) });
    await expect(readUtf8File({ path, maxBytes: SMALL_CAP_BYTES, fileSystem })).rejects.toThrow(
      `${path} is larger than ${SMALL_CAP_BYTES} bytes`,
    );
  });
});

describe('readPlan with a path to a file', () => {
  it('refuses a .json file, because its escapes would be stored as text', async () => {
    const planPath = await planWithFileOf({ fileName: 'source.json', content: JSON_BODY });
    expect(await problemKeysOf({ planPath })).toEqual([OutputTextKey.ImportPlanJsonPath]);
  });

  it('refuses a .jsonl file', async () => {
    const planPath = await planWithFileOf({ fileName: 'source.jsonl', content: JSON_BODY });
    expect(await problemKeysOf({ planPath })).toEqual([OutputTextKey.ImportPlanJsonPath]);
  });

  it('refuses a file of any extension whose body is a JSON object', async () => {
    const planPath = await planWithFileOf({ fileName: 'source.txt', content: JSON_BODY });
    expect(await problemKeysOf({ planPath })).toEqual([OutputTextKey.ImportPlanJsonPath]);
  });

  it('accepts a prose file, and does not refuse it as JSON', async () => {
    const planPath = await planWithFileOf({ fileName: 'source.txt', content: PROSE });
    expect(await problemKeysOf({ planPath })).not.toContain(OutputTextKey.ImportPlanJsonPath);
  });
});
