import { describe, expect, it } from 'vitest';
import { SOURCE_CHUNK_CHARACTERS, SOURCE_CHUNK_OVERLAP_CHARACTERS, TEXT_MAX_LENGTH } from '../src/constants';
import { chunkText, decodeVector, encodeVector, normalizedVector } from '../src/source-chunks';

describe('chunkText', () => {
  it('cuts a full part, at the remembered text limit, into chunks the embedding model reads', () => {
    const chunks = chunkText({ text: 'p'.repeat(TEXT_MAX_LENGTH) });
    const step = SOURCE_CHUNK_CHARACTERS - SOURCE_CHUNK_OVERLAP_CHARACTERS;
    expect(chunks.every((chunk) => chunk.length <= SOURCE_CHUNK_CHARACTERS)).toBe(true);
    expect(chunks).toHaveLength(Math.ceil((TEXT_MAX_LENGTH - SOURCE_CHUNK_CHARACTERS) / step) + 1);
  });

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

describe('encodeVector, decodeVector and normalizedVector', () => {
  it('decodes a stored vector back to its unit direction', () => {
    const decoded = Array.from(decodeVector({ encoded: encodeVector({ vector: [3, 4] }) }));
    expect(decoded[0]).toBeCloseTo(0.6, 2);
    expect(decoded[1]).toBeCloseTo(0.8, 2);
  });

  it('normalizes a query vector to unit length', () => {
    const normalized = Array.from(normalizedVector({ vector: [3, 4] }));
    expect(normalized[0]).toBeCloseTo(0.6, 6);
    expect(normalized[1]).toBeCloseTo(0.8, 6);
  });

  it('refuses a zero vector', () => {
    expect(() => encodeVector({ vector: [0, 0] })).toThrow('Zero vector');
    expect(() => normalizedVector({ vector: [0, 0] })).toThrow('Zero vector');
  });
});
