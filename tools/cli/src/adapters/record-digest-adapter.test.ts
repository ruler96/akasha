import { describe, expect, it } from 'vitest';
import { recordSha256Of } from '@akasha/core';
import { nodeRecordDigest } from './record-digest-adapter';

const KNOWN_DIGESTS = [
  { text: '', digest: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' },
  { text: 'abc', digest: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' },
  {
    text: 'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
    digest: '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  },
];

describe('nodeRecordDigest', () => {
  it('matches the published SHA-256 test vectors, including the padding boundary', async () => {
    const digest = nodeRecordDigest();
    expect(await Promise.all(KNOWN_DIGESTS.map(({ text }) => digest.digestOf({ text })))).toEqual(
      KNOWN_DIGESTS.map((known) => known.digest),
    );
  });

  it('digests a record independently of the order of its keys', async () => {
    expect(await recordSha256Of({ record: { id: 1, title: 'Extrato' }, digest: nodeRecordDigest() })).toBe(
      await recordSha256Of({ record: { title: 'Extrato', id: 1 }, digest: nodeRecordDigest() }),
    );
  });
});
