import { describe, expect, it } from 'vitest';
import { RelationKind } from './contract';
import { EdgeRejectionReason } from './edge-extractor-port';
import { EdgeConfidence } from './graph-enums';
import { acceptedEdgesOf, chunkEdgeResponseSchema } from './edge-response';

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

  it('drops an edge whose validFrom is not AAAA-MM-DD and counts it by its field, so a year alone never becomes a valid from', () => {
    expect(acceptedEdgesOf({ rawEdges: [{ ...EDGE, validFrom: '2019' }] })).toEqual({
      edges: [],
      rejections: [{ reason: 'validFrom', count: 1 }],
    });
  });

  it('drops an edge whose confidence is outside the two values and counts it by its field', () => {
    expect(acceptedEdgesOf({ rawEdges: [{ ...EDGE, confidence: 'high' }] })).toEqual({
      edges: [],
      rejections: [{ reason: 'confidence', count: 1 }],
    });
  });
});

describe('an edge the model wrote in no readable shape', () => {
  it('is counted as unreadable, not under a generic edge reason', () => {
    expect(acceptedEdgesOf({ rawEdges: ['not an edge'] })).toEqual({
      edges: [],
      rejections: [{ reason: EdgeRejectionReason.Unreadable, count: 1 }],
    });
  });
});
