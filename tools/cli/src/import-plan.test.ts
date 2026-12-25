import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OutputTextKey } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { CommandFailure } from './command-failure';
import { ImportPlanFailure, readPlan, readUtf8File } from './import-plan';

const SMALL_CAP_BYTES = 8;
const PROSE = 'Helena é sócia da Brisa Tecnologia desde 2024.';
const JSON_BODY = JSON.stringify({ text: 'S\\u00f3cia da Brisa' });

async function planWithFileOf({ fileName, content }: { fileName: string; content: string }): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'akasha-plan-'));
  await writeFile(join(directory, fileName), content);
  const planPath = join(directory, 'plan.jsonl');
  await writeFile(planPath, `${JSON.stringify({ externalReference: 'ref-1', path: fileName })}\n`);
  return planPath;
}

async function problemKeysOf({ planPath }: { planPath: string }): Promise<OutputTextKey[]> {
  const failure = await readPlan({ path: planPath }).catch((error: unknown) => error);
  if (!(failure instanceof ImportPlanFailure)) return [];
  return failure.problems.flatMap(({ reason }) => (reason instanceof CommandFailure ? [reason.key] : []));
}

describe('readUtf8File', () => {
  it('refuses a file over the import read cap before reading it into memory', async () => {
    const path = join(await mkdtemp(join(tmpdir(), 'akasha-plan-')), 'plan.txt');
    await writeFile(path, 'x'.repeat(SMALL_CAP_BYTES + 1));
    await expect(readUtf8File({ path, maxBytes: SMALL_CAP_BYTES })).rejects.toThrow(`${path} is larger than ${SMALL_CAP_BYTES} bytes`);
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
