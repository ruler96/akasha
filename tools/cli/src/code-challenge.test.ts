import { createHash, randomBytes } from 'node:crypto';
import type { Random } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { createCodeChallenge, createState } from './code-challenge';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';

const MINIMUM_VERIFIER_LENGTH = 43;
const systemRandomBytes: Random = {
  uuid: () => crypto.randomUUID(),
  fraction: () => 0,
  bytes: ({ length }) => new Uint8Array(randomBytes(length)),
};

describe('code challenge', () => {
  it('the challenge is the S256 digest of the verifier, base64url without padding', async () => {
    const { verifier, challenge } = await createCodeChallenge({ random: systemRandomBytes, digest: SHA256_RECORD_DIGEST });
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(challenge).not.toContain('=');
    expect(verifier.length).toBeGreaterThanOrEqual(MINIMUM_VERIFIER_LENGTH);
  });

  it('every verifier and every state comes from the random port', async () => {
    const random = systemRandomBytes;
    const first = await createCodeChallenge({ random, digest: SHA256_RECORD_DIGEST });
    const second = await createCodeChallenge({ random, digest: SHA256_RECORD_DIGEST });
    expect(first.verifier).not.toBe(second.verifier);
    expect(createState({ random })).not.toBe(createState({ random }));
  });
});
