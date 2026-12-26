import { createHash } from 'node:crypto';
import { env } from 'cloudflare:test';
import { handoffAttachmentKeyOf } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { handoffAttachmentBlobStoreOf } from '../../src/adapters/handoff-attachment-blobs';

const OWNER_ID = 'owner-handoff-blob';
const HANDOFF_ID = 7;
const BYTES = new TextEncoder().encode('attachment bytes');
const SHA256 = createHash('sha256').update(BYTES).digest('hex');
const RANGE_LENGTH = 10;

function storeOf() {
  return handoffAttachmentBlobStoreOf({
    env,
    keyOf: ({ handoffId, sha256 }) => handoffAttachmentKeyOf({ ownerId: OWNER_ID, handoffId, sha256 }),
  });
}

describe('handoffAttachmentBlobStoreOf', () => {
  it('writes, reads a range and removes under the key it is given', async () => {
    const store = storeOf();
    await store.write({ handoffId: HANDOFF_ID, sha256: SHA256, body: BYTES });
    expect(await env.MEDIA.head(handoffAttachmentKeyOf({ ownerId: OWNER_ID, handoffId: HANDOFF_ID, sha256: SHA256 }))).not.toBeNull();
    const range = await store.readRange({ handoffId: HANDOFF_ID, sha256: SHA256, offset: 0, length: RANGE_LENGTH });
    expect(new TextDecoder().decode(range as Uint8Array)).toBe('attachment');
    await store.remove({ handoffId: HANDOFF_ID, sha256: SHA256 });
    expect(await store.readRange({ handoffId: HANDOFF_ID, sha256: SHA256, offset: 0, length: RANGE_LENGTH })).toBeNull();
  });
});
