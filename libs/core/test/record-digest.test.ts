import { describe, expect, it } from 'vitest';
import { canonicalJsonOf, recordSha256Of, sha256HexOf } from '../src/record-digest';

const KNOWN_DIGESTS = [
  { text: '', digest: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { text: 'abc', digest: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' },
  {
    text: 'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
    digest: '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  },
];

describe('sha256HexOf', () => {
  it('matches the published SHA-256 test vectors, including the padding boundary', () => {
    expect(KNOWN_DIGESTS.map(({ text }) => sha256HexOf({ text }))).toEqual(KNOWN_DIGESTS.map(({ digest }) => digest));
  });
});

describe('recordSha256Of', () => {
  it('does not depend on the order of the keys', () => {
    expect(recordSha256Of({ record: { id: 1, title: 'Extrato' } })).toBe(recordSha256Of({ record: { title: 'Extrato', id: 1 } }));
  });

  it('changes when a field changes', () => {
    expect(recordSha256Of({ record: { id: 1, title: 'Extrato' } })).not.toBe(recordSha256Of({ record: { id: 1, title: 'Extrat0' } }));
  });

  it('sorts keys of nested objects and arrays', () => {
    expect(canonicalJsonOf({ value: { b: [{ d: 1, c: 2 }], a: null } })).toBe('{"a":null,"b":[{"c":2,"d":1}]}');
  });
});
