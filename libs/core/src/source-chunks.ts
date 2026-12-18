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

export function quantizeVector({ vector }: { vector: number[] }): Int8Array {
  return Int8Array.from(normalizedVector({ vector }), (value) => Math.round(value * VECTOR_QUANTIZATION_SCALE));
}

export function encodeVector({ vector }: { vector: number[] }): string {
  return btoa(String.fromCharCode(...new Uint8Array(quantizeVector({ vector }).buffer)));
}

// NB ADR 0019: stored vectors decode with a plain loop, the Array.from callback form costs about twenty times more per chunk.
export function decodeQuantizedVector({ encoded }: { encoded: string }): Int8Array {
  const binary = atob(encoded);
  const decoded = new Int8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) decoded[index] = binary.charCodeAt(index);
  return decoded;
}

export function decodeVector({ encoded }: { encoded: string }): Float32Array {
  return Float32Array.from(decodeQuantizedVector({ encoded }), (value) => value / VECTOR_QUANTIZATION_SCALE);
}
