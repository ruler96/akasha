import { AttachmentOutcome } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { attachAnswerSchema } from './rendition-attach';

describe('attachAnswerSchema', () => {
  it.each(Object.values(AttachmentOutcome))('accepts the %s outcome the server answers', (outcome) => {
    const answer = { results: [{ externalReference: 'reference-1', outcome, sourceId: null, reason: null }] };
    expect(attachAnswerSchema.parse(answer).results).toHaveLength(1);
  });
});
