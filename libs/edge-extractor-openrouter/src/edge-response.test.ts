import { describe, expect, it } from 'vitest';
import { EdgeConfidence, RelationKind } from '@akasha/core';
import { chunkEdgeResponseSchema } from './edge-response';

const EDGE = {
  from: 'dono',
  relation: RelationKind.Spouse,
  label: 'spouse',
  to: 'Helena',
  evidence: 'Helena é a esposa do dono',
  validFrom: '2019-03-01',
  confidence: EdgeConfidence.Explicit,
};

describe('chunk edge response schema', () => {
  it('accepts a stated date, a null date, and each confidence', () => {
    const parsed = chunkEdgeResponseSchema.safeParse({
      kind: 'personal-note',
      edges: [EDGE, { ...EDGE, validFrom: null, confidence: EdgeConfidence.Implied }],
    });
    expect(parsed.success).toBe(true);
  });

  it('refuses a date that is not AAAA-MM-DD, so a year alone never becomes a valid from', () => {
    expect(chunkEdgeResponseSchema.safeParse({ kind: 'personal-note', edges: [{ ...EDGE, validFrom: '2019' }] }).success).toBe(false);
  });

  it('refuses a confidence outside the two values', () => {
    expect(chunkEdgeResponseSchema.safeParse({ kind: 'personal-note', edges: [{ ...EDGE, confidence: 'high' }] }).success).toBe(false);
  });
});
