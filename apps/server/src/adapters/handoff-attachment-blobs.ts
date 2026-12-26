import type { HandoffAttachmentBlobStore } from '@akasha/core';
import { type HandoffAttachmentKeyOf } from '../types/handoff-attachments.types';

export function handoffAttachmentBlobStoreOf({
  env,
  keyOf,
}: {
  env: Cloudflare.Env;
  keyOf: HandoffAttachmentKeyOf;
}): HandoffAttachmentBlobStore {
  const bucket = env.MEDIA;
  return {
    async write({ handoffId, sha256, body }) {
      await bucket.put(keyOf({ handoffId, sha256 }), body, { sha256 });
    },
    async readRange({ handoffId, sha256, offset, length }) {
      const object = await bucket.get(keyOf({ handoffId, sha256 }), { range: { offset, length } });
      if (object === null) return null;
      return new Uint8Array(await object.arrayBuffer());
    },
    async remove({ handoffId, sha256 }) {
      await bucket.delete(keyOf({ handoffId, sha256 }));
    },
  };
}
