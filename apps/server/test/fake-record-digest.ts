import { createHash } from 'node:crypto';
import type { RecordDigestPort } from '@akasha/core';

const HASH_ALGORITHM = 'sha256';
const HEX_ENCODING = 'hex';

export const fakeRecordDigest: RecordDigestPort = {
  digestOf: async ({ text }) => createHash(HASH_ALGORITHM).update(text).digest(HEX_ENCODING),
  digestOfBytes: async ({ bytes }) => createHash(HASH_ALGORITHM).update(bytes).digest(HEX_ENCODING),
};
