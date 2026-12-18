import { SOURCE_CHUNK_CHARACTERS, SOURCE_CHUNK_OVERLAP_CHARACTERS, VECTOR_QUANTIZATION_SCALE } from './constants';

export function chunkText({ text }: { text: string }): string[] {
  if (text.length === 0) return [];
  const step = SOURCE_CHUNK_CHARACTERS - SOURCE_CHUNK_OVERLAP_CHARACTERS;
  const startCount = text.length <= SOURCE_CHUNK_CHARACTERS ? 1 : Math.ceil((text.length - SOURCE_CHUNK_CHARACTERS) / step) + 1;
  return Array.from({ length: startCount }, (_, index) => text.slice(index * step, index * step + SOURCE_CHUNK_CHARACTERS));
}

export function normalizedVector({ vector }: { vector: number[] }): Float32Array {
  const norm = Math.sqrt(vector.reduce((total, value) => total + value * value, 0));
  if (norm === 0) throw new Error('Zero vector has no direction');
  return Float32Array.from(vector, (value) => value / norm);
}

export function encodeVector({ vector }: { vector: number[] }): string {
  const quantized = Int8Array.from(normalizedVector({ vector }), (value) => Math.round(value * VECTOR_QUANTIZATION_SCALE));
  return btoa(String.fromCharCode(...new Uint8Array(quantized.buffer)));
}

export function decodeVector({ encoded }: { encoded: string }): Float32Array {
  const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
  return Float32Array.from(new Int8Array(bytes.buffer), (value) => value / VECTOR_QUANTIZATION_SCALE);
}
