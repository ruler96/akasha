import { describe, expect, it } from 'vitest';
import { MEDIA_VISION_MODEL } from '../../src/adapters/extractor-adapter';
import { SOURCE_EMBEDDING_MODEL } from '../../src/adapters/embedder-adapter';

describe('the Workers AI model identifiers', () => {
  it('pins the vision model the extractor asks for', () => {
    expect(MEDIA_VISION_MODEL).toBe('@cf/google/gemma-4-26b-a4b-it');
  });

  it('pins the embedding model the embedder asks for', () => {
    expect(SOURCE_EMBEDDING_MODEL).toBe('@cf/baai/bge-m3');
  });
});
