import { createHash } from 'node:crypto';
import type { RecordDigestPort } from '@akasha/core';

const HASH_ALGORITHM = 'sha256';
const DIGEST_ENCODING = 'hex';

export const SHA256_RECORD_DIGEST: RecordDigestPort = {
  digestOf: async ({ text }) => createHash(HASH_ALGORITHM).update(text).digest(DIGEST_ENCODING),
  digestOfBytes: async ({ bytes }) => createHash(HASH_ALGORITHM).update(bytes).digest(DIGEST_ENCODING),
};
