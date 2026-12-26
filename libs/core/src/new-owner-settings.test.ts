import { describe, expect, it } from 'vitest';
import { ChunkKind, DEFAULT_IGNORED_CHUNK_KINDS } from './chunk-kind';
import { Sensitivity } from './contract';
import { newOwnerSettingsOf } from './new-owner-settings';
import { RelationshipReview } from './owner-relationship-review';

describe('new owner settings', () => {
  it('start personal, owner reviewed and ignoring code, templates and technical specs', () => {
    expect(newOwnerSettingsOf()).toEqual({
      edgeCeiling: Sensitivity.Personal,
      relationshipReview: RelationshipReview.OwnerReviews,
      ignoredChunkKinds: [ChunkKind.Code, ChunkKind.Template, ChunkKind.TechnicalSpec],
    });
  });

  it('hand out a list that cannot change the shared default', () => {
    newOwnerSettingsOf().ignoredChunkKinds.push(ChunkKind.Other);
    expect(newOwnerSettingsOf().ignoredChunkKinds).toEqual(DEFAULT_IGNORED_CHUNK_KINDS);
  });
});
