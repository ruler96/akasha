import { describe, expect, it } from 'vitest';
import { restoreLegacyRecordSchema } from '@akasha/core';
import { z } from 'zod';
import { countsOf, describeOf, isHangOf, minimalFailingOf, RoundOutcome } from '../scripts/restore-bisect-command';
import v1ExportFixture from './fixtures/v1-export-marta.json';

const records = z.array(restoreLegacyRecordSchema).parse(v1ExportFixture);

function recordAt({ index }: { index: number }): (typeof records)[number] {
  const record = records[index];
  if (record === undefined) throw new Error('The fixture has no record at this index');
  return record;
}

describe('restore bisect', () => {
  it('counts a timed out or dropped probe as a hang, and an answered or refused one as no hang', () => {
    expect(isHangOf({ outcome: RoundOutcome.TimedOut })).toBe(true);
    expect(isHangOf({ outcome: RoundOutcome.Dropped })).toBe(true);
    expect(isHangOf({ outcome: RoundOutcome.Answered })).toBe(false);
    expect(isHangOf({ outcome: RoundOutcome.Refused })).toBe(false);
  });

  it('finds the single record that makes the probe fail', async () => {
    const culprit = recordAt({ index: records.length - 1 });
    const minimal = await minimalFailingOf({
      candidates: records,
      isFailing: async (subset) => subset.includes(culprit),
    });
    expect(minimal).toEqual([culprit]);
  });

  it('keeps both records when the probe only fails with the pair together', async () => {
    const first = recordAt({ index: 0 });
    const second = recordAt({ index: 1 });
    const minimal = await minimalFailingOf({
      candidates: records,
      isFailing: async (subset) => subset.includes(first) && subset.includes(second),
    });
    expect(minimal).toHaveLength(2);
    expect(minimal).toEqual(expect.arrayContaining([first, second]));
  });

  it('tallies the records by kind', () => {
    const first = recordAt({ index: 0 });
    expect(countsOf({ records: [first] })).toBe(`${first.record}=1`);
    expect(countsOf({ records: [first, first] })).toBe(`${first.record}=2`);
  });

  it('describes a record with its position, size and whether it is a text part', () => {
    const first = recordAt({ index: 0 });
    const [header, ...fields] = describeOf({ record: first, index: 0 });
    expect(header).toMatch(new RegExp(`^record 1: kind=${first.record} bytes=\\d+ .* textPart=no digest=no superseded=no$`));
    expect(fields.length).toBeGreaterThan(0);
    expect(fields.every((line) => line.startsWith('  field '))).toBe(true);
  });
});
