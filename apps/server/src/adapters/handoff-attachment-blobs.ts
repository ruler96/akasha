import type { HandoffAttachmentBlobStore } from '@akasha/core';
import { handoffAttachmentKeyOf } from '../media-key';

export function r2HandoffAttachmentBlobStoreOf({ env, ownerId }: { env: Cloudflare.Env; ownerId: string }): HandoffAttachmentBlobStore {
  const bucket = env.MEDIA;
  return {
    async write({ handoffId, sha256, body }) {
      await bucket.put(handoffAttachmentKeyOf({ ownerId, handoffId, sha256 }), body, { sha256 });
    },
    async readRange({ handoffId, sha256, offset, length }) {
      const object = await bucket.get(handoffAttachmentKeyOf({ ownerId, handoffId, sha256 }), { range: { offset, length } });
      if (object === null) return null;
      return new Uint8Array(await object.arrayBuffer());
    },
    async remove({ handoffId, sha256 }) {
      await bucket.delete(handoffAttachmentKeyOf({ ownerId, handoffId, sha256 }));
    },
  };
}
