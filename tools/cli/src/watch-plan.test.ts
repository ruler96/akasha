import { MediaType, SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { describe, expect, it } from 'vitest';
import { readPlan } from './import-plan';
import { WATCH_INTAKE_MODEL } from './constants';
import { watchPlanLinesOf } from './watch-plan';
import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';

const DIRECTORY = '/watch-plan';
const FILE_MODE_FOR_TEST = 0o600;

async function writeTextOf({ fileSystem, path, text }: { fileSystem: FileSystem; path: string; text: string }): Promise<void> {
  await fileSystem.writeText({
    path,
    text,
    mode: FILE_MODE_FOR_TEST,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

describe('watchPlanLinesOf', () => {
  it('turns each changed file into one plan line in the folder box, referenced by its hash, dated by the file', () => {
    const lines = watchPlanLinesOf({
      box: 'home',
      files: [
        {
          path: '/Users/someone/Receipts/receipt.pdf',
          sha256: 'aaa',
          size: 10,
          mime: 'application/pdf',
          modifiedDate: '2026-12-01',
          modifiedAt: 0,
        },
      ],
    });

    expect(lines).toEqual([
      {
        externalReference: 'watch:aaa',
        box: 'home',
        title: 'receipt.pdf',
        text: 'receipt.pdf aaa',
        originalDate: '2026-12-01',
        sourceType: MediaType.Note,
        model: WATCH_INTAKE_MODEL,
        mediaPaths: [{ path: '/Users/someone/Receipts/receipt.pdf', mime: 'application/pdf' }],
      },
    ]);
  });

  it('writes lines the import plan reader accepts', async () => {
    const fileSystem = createFakeFileSystem({ clock: systemClock.now });
    await fileSystem.makeDirectory({ path: DIRECTORY, mode: null });
    const receiptPath = `${DIRECTORY}/receipt.pdf`;
    await writeTextOf({ fileSystem, path: receiptPath, text: 'receipt' });
    const planPath = `${DIRECTORY}/plan.jsonl`;
    const lines = watchPlanLinesOf({
      box: 'home',
      files: [{ path: receiptPath, sha256: 'aaa', size: 7, mime: 'application/pdf', modifiedDate: '2026-12-01', modifiedAt: 0 }],
    });
    await writeTextOf({ fileSystem, path: planPath, text: lines.map((line) => JSON.stringify(line)).join('\n') });

    await expect(readPlan({ path: planPath, fileSystem, digest: SHA256_RECORD_DIGEST })).resolves.toBeDefined();
  });
});
