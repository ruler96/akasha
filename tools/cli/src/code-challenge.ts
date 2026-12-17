import { createHash, randomBytes } from 'node:crypto';
import { STATE_BYTES, VERIFIER_BYTES } from './auth-constants';

const ENCODING = 'base64url';
const HASH_ALGORITHM = 'sha256';

export type CodeChallenge = { verifier: string; challenge: string };

export function createCodeChallenge(): CodeChallenge {
  const verifier = randomBytes(VERIFIER_BYTES).toString(ENCODING);
  return { verifier, challenge: createHash(HASH_ALGORITHM).update(verifier).digest(ENCODING) };
}

export function createState(): string {
  return randomBytes(STATE_BYTES).toString(ENCODING);
}
