import type { RecordDigestPort } from '@akasha/core';

const HASH_ALGORITHM = 'SHA-256';
const HEX_RADIX = 16;
const HEX_BYTE_WIDTH = 2;

export async function bytesSha256Hex({ bytes }: { bytes: BufferSource }): Promise<string> {
  const digest = await crypto.subtle.digest(HASH_ALGORITHM, bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(HEX_RADIX).padStart(HEX_BYTE_WIDTH, '0')).join('');
}

export function sha256Hex({ text }: { text: string }): Promise<string> {
  return bytesSha256Hex({ bytes: new TextEncoder().encode(text) });
}

export const serverRecordDigest: RecordDigestPort = { digestOf: sha256Hex, digestOfBytes: bytesSha256Hex };
