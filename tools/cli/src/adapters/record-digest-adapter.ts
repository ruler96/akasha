import type { RecordDigestPort } from '@akasha/core';
import { createHash } from 'node:crypto';

const HASH_ALGORITHM = 'sha256';
const DIGEST_ENCODING = 'hex';

export function nodeRecordDigest(): RecordDigestPort {
  return {
    digestOf: async ({ text }) => createHash(HASH_ALGORITHM).update(text).digest(DIGEST_ENCODING),
    digestOfBytes: async ({ bytes }) => createHash(HASH_ALGORITHM).update(bytes).digest(DIGEST_ENCODING),
  };
}
