import type { Random, RecordDigestPort } from '@akasha/core';
import { STATE_BYTES, VERIFIER_BYTES } from './auth-constants';

const ENCODING = 'base64url';
const HEX_ENCODING = 'hex';

export type CodeChallenge = { verifier: string; challenge: string };

export async function createCodeChallenge({ random, digest }: { random: Random; digest: RecordDigestPort }): Promise<CodeChallenge> {
  const verifier = Buffer.from(random.bytes({ length: VERIFIER_BYTES })).toString(ENCODING);
  const digestHex = await digest.digestOf({ text: verifier });
  return { verifier, challenge: Buffer.from(digestHex, HEX_ENCODING).toString(ENCODING) };
}

export function createState({ random }: { random: Random }): string {
  return Buffer.from(random.bytes({ length: STATE_BYTES })).toString(ENCODING);
}
