const MAJOR_UNSIGNED = 0;
const MAJOR_NEGATIVE = 1;
const MAJOR_BYTES = 2;
const MAJOR_TEXT = 3;
const MAJOR_MAP = 5;
const MAJOR_SHIFT = 5;
const ONE_BYTE_LIMIT = 24;
const TWO_BYTE_LIMIT = 256;
const ONE_BYTE_MARKER = 24;
const TWO_BYTE_MARKER = 25;
const BYTE_RANGE = 256;

export type CborValue = number | string | Uint8Array | Map<number | string, CborValue>;

function head({ major, length }: { major: number; length: number }): number[] {
  const marker = major << MAJOR_SHIFT;
  if (length < ONE_BYTE_LIMIT) return [marker | length];
  if (length < TWO_BYTE_LIMIT) return [marker | ONE_BYTE_MARKER, length];
  return [marker | TWO_BYTE_MARKER, Math.floor(length / BYTE_RANGE), length % BYTE_RANGE];
}

export function encodeCbor(value: CborValue): number[] {
  if (typeof value === 'number' && value >= 0) return head({ major: MAJOR_UNSIGNED, length: value });
  if (typeof value === 'number') return head({ major: MAJOR_NEGATIVE, length: -1 - value });
  if (typeof value === 'string') {
    const bytes = new TextEncoder().encode(value);
    return [...head({ major: MAJOR_TEXT, length: bytes.length }), ...bytes];
  }
  if (value instanceof Uint8Array) return [...head({ major: MAJOR_BYTES, length: value.length }), ...value];
  const entries = [...value.entries()].flatMap(([key, entry]) => [...encodeCbor(key), ...encodeCbor(entry)]);
  return [...head({ major: MAJOR_MAP, length: value.size }), ...entries];
}
