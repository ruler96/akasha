import type { Random } from './random-port';
import type { RecordDigestPort } from './record-digest-port';
import { CODE_VERIFIER_BYTES, OAUTH_STATE_BYTES } from './constants';
import { ByteEncoding, bytesOfHex, textOfBytes } from './byte-text';
import type { CodeChallenge } from './types/code-challenge.types';

export async function createCodeChallenge({ random, digest }: { random: Random; digest: RecordDigestPort }): Promise<CodeChallenge> {
  const verifier = textOfBytes({ bytes: random.bytes({ length: CODE_VERIFIER_BYTES }), encoding: ByteEncoding.Base64Url });
  const digestHex = await digest.digestOf({ text: verifier });
  return { verifier, challenge: textOfBytes({ bytes: bytesOfHex({ text: digestHex }), encoding: ByteEncoding.Base64Url }) };
}

export function createState({ random }: { random: Random }): string {
  return textOfBytes({ bytes: random.bytes({ length: OAUTH_STATE_BYTES }), encoding: ByteEncoding.Base64Url });
}
