import { EmbedOutcomeKind, type Embedder } from '@akasha/core';

const HASHING_DIMENSIONS = 64;
const HASHING_MODEL = 'hashing-test';
const SHARED_DIMENSION = 0;
const HASH_MODULUS = 65_536;
const WORD_SEPARATOR = /\W+/;

function bucketOf({ word }: { word: string }): number {
  const hash = [...word].reduce((total, character) => (total * 31 + character.charCodeAt(0)) % HASH_MODULUS, 0);
  return (hash % (HASHING_DIMENSIONS - 1)) + 1;
}

function vectorOf({ text }: { text: string }): number[] {
  const vector = Array.from({ length: HASHING_DIMENSIONS }, () => 0);
  vector[SHARED_DIMENSION] = 1;
  text
    .toLowerCase()
    .split(WORD_SEPARATOR)
    .filter((word) => word.length > 0)
    .forEach((word) => {
      const bucket = bucketOf({ word });
      const current = vector[bucket];
      vector[bucket] = (current === undefined ? 0 : current) + 1;
    });
  return vector;
}

export const HASHING_EMBEDDER: Embedder = {
  model: HASHING_MODEL,
  dimension: HASHING_DIMENSIONS,
  embed: async ({ texts }) => ({ outcome: EmbedOutcomeKind.Vectors, vectors: texts.map((text) => vectorOf({ text })) }),
};
