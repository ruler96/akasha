import { describe, expect, it } from 'vitest';
import { ByteEncoding, textOfBytes } from '../src/byte-text';
import { createCodeChallenge, createState } from '../src/code-challenge';
import type { Random } from '../src/random-port';
import type { RecordDigestPort } from '../src/record-digest-port';

const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const MINIMUM_VERIFIER_LENGTH = 43;
const BASE64_GROUP_LENGTH = 4;
const BASE64_PADDING = '=';
const BASE64_PLUS = '+';
const BASE64_SLASH = '/';
const BASE64URL_PLUS = '-';
const BASE64URL_SLASH = '_';
const CHARACTER_CODE_OFFSET = 0;

function bytesOfBase64Url({ text }: { text: string }): Uint8Array<ArrayBuffer> {
  const padded = text
    .replaceAll(BASE64URL_PLUS, BASE64_PLUS)
    .replaceAll(BASE64URL_SLASH, BASE64_SLASH)
    .padEnd(Math.ceil(text.length / BASE64_GROUP_LENGTH) * BASE64_GROUP_LENGTH, BASE64_PADDING);
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(CHARACTER_CODE_OFFSET));
}

function rfcDigest(): RecordDigestPort & { texts: string[] } {
  const texts: string[] = [];
  const hex = textOfBytes({ bytes: bytesOfBase64Url({ text: RFC_CHALLENGE }), encoding: ByteEncoding.Hex });
  return {
    texts,
    digestOf: async ({ text }) => {
      texts.push(text);
      return hex;
    },
    digestOfBytes: async () => hex,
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
    const digest = rfcDigest();
    const random: Random = { ...countingRandom(), bytes: () => bytesOfBase64Url({ text: RFC_VERIFIER }) };
    const { verifier, challenge } = await createCodeChallenge({ random, digest });
    expect(verifier).toBe(RFC_VERIFIER);
    expect(digest.texts).toEqual([RFC_VERIFIER]);
    expect(challenge).toBe(RFC_CHALLENGE);
    expect(challenge).not.toContain(BASE64_PADDING);
    expect(verifier.length).toBeGreaterThanOrEqual(MINIMUM_VERIFIER_LENGTH);
  });

  it('every verifier and every state comes from the random port', async () => {
    const random = countingRandom();
    const first = await createCodeChallenge({ random, digest: rfcDigest() });
    const second = await createCodeChallenge({ random, digest: rfcDigest() });
    expect(first.verifier).not.toBe(second.verifier);
    expect(createState({ random })).not.toBe(createState({ random }));
  });

  it('base64url of a known vector uses the URL alphabet and drops the padding', () => {
    expect(textOfBytes({ bytes: Uint8Array.of(0xfb, 0xff), encoding: ByteEncoding.Base64Url })).toBe('-_8');
  });
});
