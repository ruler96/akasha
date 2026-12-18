import { describe, expect, it } from 'vitest';
import { SOURCE_CHUNK_CHARACTERS, SOURCE_CHUNK_OVERLAP_CHARACTERS } from '../src/constants';
import { chunkText, decodeVector, encodeVector, quantizedSimilarity } from '../src/source-chunks';

describe('chunkText', () => {
  it('keeps a short text as one chunk', () => {
    expect(chunkText({ text: 'short note' })).toEqual(['short note']);
  });

  it('splits a long text into overlapping chunks that cover the whole text', () => {
    const text = 'x'.repeat(SOURCE_CHUNK_CHARACTERS * 2 + 50);
    const chunks = chunkText({ text });
    expect(chunks).toHaveLength(3);
    expect(chunks.every((chunk) => chunk.length <= SOURCE_CHUNK_CHARACTERS)).toBe(true);
    expect(chunks.at(-1)?.length).toBeGreaterThan(0);
    const step = SOURCE_CHUNK_CHARACTERS - SOURCE_CHUNK_OVERLAP_CHARACTERS;
    expect(chunks.map((chunk) => chunk.length).reduce((total, length) => total + length, 0)).toBeGreaterThanOrEqual(text.length - step);
  });
});

describe('encodeVector and quantizedSimilarity', () => {
  it('scores a vector against itself as 1 and an orthogonal vector as 0', () => {
    const same = decodeVector({ encoded: encodeVector({ vector: [3, 4] }) });
    const orthogonal = decodeVector({ encoded: encodeVector({ vector: [-4, 3] }) });
    expect(quantizedSimilarity({ left: same, right: same })).toBeCloseTo(1, 1);
    expect(quantizedSimilarity({ left: same, right: orthogonal })).toBeCloseTo(0, 1);
  });

  it('refuses a zero vector and vectors of different sizes', () => {
    expect(() => encodeVector({ vector: [0, 0] })).toThrow('Zero vector');
    expect(() =>
      quantizedSimilarity({ left: decodeVector({ encoded: encodeVector({ vector: [1, 0] }) }), right: new Int8Array([1]) }),
    ).toThrow('different sizes');
  });
});
