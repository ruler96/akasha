import { SOURCE_CHUNK_CHARACTERS, SOURCE_CHUNK_OVERLAP_CHARACTERS, VECTOR_QUANTIZATION_SCALE } from './constants';

export function chunkText({ text }: { text: string }): string[] {
  if (text.length === 0) return [];
  const step = SOURCE_CHUNK_CHARACTERS - SOURCE_CHUNK_OVERLAP_CHARACTERS;
  const startCount = text.length <= SOURCE_CHUNK_CHARACTERS ? 1 : Math.ceil((text.length - SOURCE_CHUNK_CHARACTERS) / step) + 1;
  return Array.from({ length: startCount }, (_, index) => text.slice(index * step, index * step + SOURCE_CHUNK_CHARACTERS));
}

export function encodeVector({ vector }: { vector: number[] }): string {
  const norm = Math.sqrt(vector.reduce((total, value) => total + value * value, 0));
  if (norm === 0) throw new Error('Zero vector has no direction');
  const bytes = Uint8Array.from(vector, (value) => Math.round((value / norm) * VECTOR_QUANTIZATION_SCALE) & 0xff);
  return btoa(String.fromCharCode(...bytes));
}

export function decodeVector({ encoded }: { encoded: string }): Int8Array {
  const binary = atob(encoded);
  return Int8Array.from(binary, (character) => (character.charCodeAt(0) << 24) >> 24);
}

export function quantizedSimilarity({ left, right }: { left: Int8Array; right: Int8Array }): number {
  if (left.length !== right.length) throw new Error('Vectors of different sizes');
  const dot = left.reduce((total, value, index) => total + value * valueAt({ values: right, index }), 0);
  return dot / (VECTOR_QUANTIZATION_SCALE * VECTOR_QUANTIZATION_SCALE);
}

function valueAt({ values, index }: { values: Int8Array; index: number }): number {
  const value = values[index];
  if (value === undefined) throw new Error('Index out of range');
  return value;
}
