import type { Random } from './random';
import type { RecordDigestPort } from './record-digest';
import { CODE_VERIFIER_BYTES, OAUTH_STATE_BYTES } from './constants';

const ENCODING = 'base64url';
const HEX_ENCODING = 'hex';

export type CodeChallenge = { verifier: string; challenge: string };

export async function createCodeChallenge({ random, digest }: { random: Random; digest: RecordDigestPort }): Promise<CodeChallenge> {
  const verifier = Buffer.from(random.bytes({ length: CODE_VERIFIER_BYTES })).toString(ENCODING);
  const digestHex = await digest.digestOf({ text: verifier });
  return { verifier, challenge: Buffer.from(digestHex, HEX_ENCODING).toString(ENCODING) };
}

export function createState({ random }: { random: Random }): string {
  return Buffer.from(random.bytes({ length: OAUTH_STATE_BYTES })).toString(ENCODING);
}
