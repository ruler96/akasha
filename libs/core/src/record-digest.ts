const SHA256_ROUND_CONSTANTS = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be,
  0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
  0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85,
  0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
  0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f,
  0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];
const SHA256_INITIAL_REGISTERS = {
  a: 0x6a09e667,
  b: 0xbb67ae85,
  c: 0x3c6ef372,
  d: 0xa54ff53a,
  e: 0x510e527f,
  f: 0x9b05688c,
  g: 0x1f83d9ab,
  h: 0x5be0cd19,
};
const SHA256_BLOCK_BYTES = 64;
const SHA256_BLOCK_WORDS = 16;
const SHA256_ROUNDS = 64;
const SHA256_WORD_BYTES = 4;
const SHA256_LENGTH_BYTES = 8;
const SHA256_PADDING_MARKER = 0x80;
const BITS_PER_BYTE = 8;
const WORD_BITS = 32;
const TWO_POW_WORD = 2 ** WORD_BITS;
const WORD_INDEX_MESSAGE = 'SHA-256 word index out of range';
const HEX_RADIX = 16;
const HEX_WORD_LENGTH = 8;

type Registers = { a: number; b: number; c: number; d: number; e: number; f: number; g: number; h: number };

function wordAt({ words, index }: { words: ArrayLike<number>; index: number }): number {
  const word = words[index];
  if (word === undefined) throw new Error(WORD_INDEX_MESSAGE);
  return word;
}

function rotateRight({ word, bits }: { word: number; bits: number }): number {
  return ((word >>> bits) | (word << (WORD_BITS - bits))) >>> 0;
}

function bigSigma0({ word }: { word: number }): number {
  return (rotateRight({ word, bits: 2 }) ^ rotateRight({ word, bits: 13 }) ^ rotateRight({ word, bits: 22 })) >>> 0;
}

function bigSigma1({ word }: { word: number }): number {
  return (rotateRight({ word, bits: 6 }) ^ rotateRight({ word, bits: 11 }) ^ rotateRight({ word, bits: 25 })) >>> 0;
}

function smallSigma0({ word }: { word: number }): number {
  return (rotateRight({ word, bits: 7 }) ^ rotateRight({ word, bits: 18 }) ^ (word >>> 3)) >>> 0;
}

function smallSigma1({ word }: { word: number }): number {
  return (rotateRight({ word, bits: 17 }) ^ rotateRight({ word, bits: 19 }) ^ (word >>> 10)) >>> 0;
}

function paddedBytesOf({ bytes }: { bytes: Uint8Array }): Uint8Array {
  const paddedLength = Math.ceil((bytes.length + 1 + SHA256_LENGTH_BYTES) / SHA256_BLOCK_BYTES) * SHA256_BLOCK_BYTES;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = SHA256_PADDING_MARKER;
  const view = new DataView(padded.buffer);
  const bitLength = bytes.length * BITS_PER_BYTE;
  view.setUint32(paddedLength - SHA256_LENGTH_BYTES, Math.floor(bitLength / TWO_POW_WORD));
  view.setUint32(paddedLength - SHA256_WORD_BYTES, bitLength % TWO_POW_WORD);
  return padded;
}

function expandedWordOf({ words, index }: { words: Uint32Array; index: number }): number {
  const sigma0 = smallSigma0({ word: wordAt({ words, index: index - 15 }) });
  const sigma1 = smallSigma1({ word: wordAt({ words, index: index - 2 }) });
  return (sigma1 + wordAt({ words, index: index - 7 }) + sigma0 + wordAt({ words, index: index - 16 })) % TWO_POW_WORD;
}

function expandedWordsOf({ block }: { block: Uint8Array }): Uint32Array {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const words = new Uint32Array(SHA256_ROUNDS);
  for (let index = 0; index < SHA256_ROUNDS; index += 1) {
    words[index] = index < SHA256_BLOCK_WORDS ? view.getUint32(index * SHA256_WORD_BYTES) : expandedWordOf({ words, index });
  }
  return words;
}

function roundOf({ registers, constant, word }: { registers: Registers; constant: number; word: number }): Registers {
  const choice = (registers.e & registers.f) ^ (~registers.e & registers.g);
  const temporary1 = (registers.h + bigSigma1({ word: registers.e }) + (choice >>> 0) + constant + word) % TWO_POW_WORD;
  const majority = (registers.a & registers.b) ^ (registers.a & registers.c) ^ (registers.b & registers.c);
  const temporary2 = (bigSigma0({ word: registers.a }) + (majority >>> 0)) % TWO_POW_WORD;
  return {
    a: (temporary1 + temporary2) % TWO_POW_WORD,
    b: registers.a,
    c: registers.b,
    d: registers.c,
    e: (registers.d + temporary1) % TWO_POW_WORD,
    f: registers.e,
    g: registers.f,
    h: registers.g,
  };
}

function compressOf({ state, block }: { state: Registers; block: Uint8Array }): Registers {
  const words = expandedWordsOf({ block });
  const working = SHA256_ROUND_CONSTANTS.reduce<Registers>(
    (registers, constant, index) => roundOf({ registers, constant, word: wordAt({ words, index }) }),
    state,
  );
  return {
    a: (state.a + working.a) % TWO_POW_WORD,
    b: (state.b + working.b) % TWO_POW_WORD,
    c: (state.c + working.c) % TWO_POW_WORD,
    d: (state.d + working.d) % TWO_POW_WORD,
    e: (state.e + working.e) % TWO_POW_WORD,
    f: (state.f + working.f) % TWO_POW_WORD,
    g: (state.g + working.g) % TWO_POW_WORD,
    h: (state.h + working.h) % TWO_POW_WORD,
  };
}

export function sha256HexOf({ text }: { text: string }): string {
  const padded = paddedBytesOf({ bytes: new TextEncoder().encode(text) });
  const blocks = Array.from({ length: padded.length / SHA256_BLOCK_BYTES }, (_, index) =>
    padded.subarray(index * SHA256_BLOCK_BYTES, (index + 1) * SHA256_BLOCK_BYTES),
  );
  const final = blocks.reduce<Registers>((state, block) => compressOf({ state, block }), SHA256_INITIAL_REGISTERS);
  return [final.a, final.b, final.c, final.d, final.e, final.f, final.g, final.h]
    .map((word) => word.toString(HEX_RADIX).padStart(HEX_WORD_LENGTH, '0'))
    .join('');
}

function sortedKeysOf({ value }: { value: unknown }): unknown {
  if (Array.isArray(value)) return value.map((item: unknown) => sortedKeysOf({ value: item }));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortedKeysOf({ value: (value as Record<string, unknown>)[key] })]),
  );
}

export function canonicalJsonOf({ value }: { value: unknown }): string {
  return JSON.stringify(sortedKeysOf({ value }));
}

export function recordSha256Of({ record }: { record: unknown }): string {
  return sha256HexOf({ text: canonicalJsonOf({ value: record }) });
}
