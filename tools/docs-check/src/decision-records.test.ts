import { describe, expect, it } from 'vitest';
import { indexRowsOf, recordStatusOf, statusKindOf } from './decision-records';

describe('decision records', () => {
  it('reads the status kind before any amendment note', () => {
    expect(statusKindOf({ status: 'Accepted; amended by 0007' })).toEqual('Accepted');
    expect(statusKindOf({ status: 'Superseded by [0009](0009-x.md)' })).toEqual('Superseded');
  });

  it('reads the number and status of each index row and skips the other lines', () => {
    const text = [
      '| Number | Title | Status | Date |',
      '| [0001](0001-a.md) | A | Accepted | 2026-12-16 |',
      '| [0019](0019-b.md) | B | Proposed | 2026-12-18 |',
    ].join('\n');
    expect(indexRowsOf({ text })).toEqual([
      { number: '0001', statusKind: 'Accepted' },
      { number: '0019', statusKind: 'Proposed' },
    ]);
  });

  it('reads the status line of a record', () => {
    expect(recordStatusOf({ text: '# 0001. A\n\n- Status: Accepted\n- Date: 2026-12-16' })).toEqual('Accepted');
  });

  it('refuses a record without a status line', () => {
    expect(() => recordStatusOf({ text: '# 0001. A' })).toThrow('Decision record has no status line');
  });
});
