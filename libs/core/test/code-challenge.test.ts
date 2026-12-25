import { describe, expect, it } from 'vitest';
import { createCodeChallenge, createState } from '../src/code-challenge';
import type { Random } from '../src/random';
import type { RecordDigestPort } from '../src/record-digest';

const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const MINIMUM_VERIFIER_LENGTH = 43;
const BASE64URL = 'base64url';
const HEX = 'hex';

function rfcDigestOf(): RecordDigestPort & { texts: string[] } {
  const texts: string[] = [];
  return {
    texts,
    digestOf: async ({ text }) => {
      texts.push(text);
      return Buffer.from(RFC_CHALLENGE, BASE64URL).toString(HEX);
    },
    digestOfBytes: async () => Buffer.from(RFC_CHALLENGE, BASE64URL).toString(HEX),
  };
}

function countingRandom(): Random {
  let calls = 0;
  return {
    uuid: () => crypto.randomUUID(),
    fraction: () => 0,
    bytes: ({ length }) => {
      calls += 1;
      return new Uint8Array(length).fill(calls);
    },
  };
}

describe('code challenge', () => {
  it('the challenge is the S256 digest of the verifier, base64url without padding', async () => {
    const digest = rfcDigestOf();
    const random: Random = { ...countingRandom(), bytes: () => new Uint8Array(Buffer.from(RFC_VERIFIER, BASE64URL)) };
    const { verifier, challenge } = await createCodeChallenge({ random, digest });
    expect(verifier).toBe(RFC_VERIFIER);
    expect(digest.texts).toEqual([RFC_VERIFIER]);
    expect(challenge).toBe(RFC_CHALLENGE);
    expect(challenge).not.toContain('=');
    expect(verifier.length).toBeGreaterThanOrEqual(MINIMUM_VERIFIER_LENGTH);
  });

  it('every verifier and every state comes from the random port', async () => {
    const random = countingRandom();
    const first = await createCodeChallenge({ random, digest: rfcDigestOf() });
    const second = await createCodeChallenge({ random, digest: rfcDigestOf() });
    expect(first.verifier).not.toBe(second.verifier);
    expect(createState({ random })).not.toBe(createState({ random }));
  });
});
