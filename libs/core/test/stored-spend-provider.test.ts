import { describe, expect, it } from 'vitest';
import { EMBEDDING_SPEND_PROVIDER } from '../src/constants';

describe('stored spend providers', () => {
  it('keeps the embedding key that existing spend rows use', () => {
    expect(EMBEDDING_SPEND_PROVIDER).toBe('Embedding');
  });
});
