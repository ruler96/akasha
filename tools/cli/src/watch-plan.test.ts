import { describe, expect, it } from 'vitest';
import { watchPlanLinesOf } from './watch-plan';

describe('watchPlanLinesOf', () => {
  it('turns each changed file into one plan line in the folder box, referenced by its hash', () => {
    const lines = watchPlanLinesOf({
      box: 'home',
      files: [{ path: '/Users/someone/Receipts/receipt.pdf', sha256: 'aaa', size: 10, mime: 'application/pdf' }],
    });

    expect(lines).toEqual([
      {
        externalReference: 'watch:aaa',
        box: 'home',
        title: 'receipt.pdf',
        text: 'receipt.pdf aaa',
        mediaPaths: [{ path: '/Users/someone/Receipts/receipt.pdf', mime: 'application/pdf' }],
      },
    ]);
  });
});
