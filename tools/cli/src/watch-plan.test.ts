import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MediaType } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { readPlan } from './import-plan';
import { WATCH_INTAKE_MODEL } from './constants';
import { watchPlanLinesOf } from './watch-plan';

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
    const directory = await mkdtemp(join(tmpdir(), 'akasha-watch-plan-'));
    const receiptPath = join(directory, 'receipt.pdf');
    await writeFile(receiptPath, 'receipt');
    const planPath = join(directory, 'plan.jsonl');
    const lines = watchPlanLinesOf({
      box: 'home',
      files: [{ path: receiptPath, sha256: 'aaa', size: 7, mime: 'application/pdf', modifiedDate: '2026-12-01', modifiedAt: 0 }],
    });
    await writeFile(planPath, lines.map((line) => JSON.stringify(line)).join('\n'));

    await expect(readPlan({ path: planPath })).resolves.toBeDefined();
  });
});
