import type { OwnerDeletionBindingsPort } from '../owner-deletion-bindings-port';
import { testEnvironment } from './test-worker';

function interruptedMediaBucketOf({ interruption }: { interruption: string }): Cloudflare.Env['MEDIA'] {
  return {
    list: (options: Parameters<Cloudflare.Env['MEDIA']['list']>[0]) => testEnvironment.MEDIA.list(options),
    delete: () => Promise.reject(new Error(interruption)),
  } as unknown as Cloudflare.Env['MEDIA'];
}

function pagedMediaBucketOf({
  keys,
  pageSize,
  deletedBatches,
}: {
  keys: string[];
  pageSize: number;
  deletedBatches: string[][];
}): Cloudflare.Env['MEDIA'] {
  return {
    list: async ({ cursor }: { cursor?: string }) => {
      const start = cursor === undefined ? 0 : Number(cursor);
      const end = start + pageSize;
      const objects = keys.slice(start, end).map((key) => ({ key }));
      return end < keys.length ? { objects, truncated: true, cursor: String(end) } : { objects, truncated: false };
    },
    delete: async (batch: string[]) => {
      deletedBatches.push(batch);
    },
  } as unknown as Cloudflare.Env['MEDIA'];
}

function pagedOauthNamespaceOf({
  names,
  pageSize,
  deleted,
}: {
  names: string[];
  pageSize: number;
  deleted: string[];
}): Cloudflare.Env['OAUTH_KV'] {
  return {
    list: async ({ prefix, cursor }: { prefix: string; cursor?: string }) => {
      const matched = names.filter((name) => name.startsWith(prefix));
      const start = cursor === undefined ? 0 : Number(cursor);
      const end = start + pageSize;
      const keys = matched.slice(start, end).map((name) => ({ name }));
      return end < matched.length ? { keys, list_complete: false, cursor: String(end) } : { keys, list_complete: true };
    },
    delete: async (name: string) => {
      deleted.push(name);
    },
  } as unknown as Cloudflare.Env['OAUTH_KV'];
}

export function ownerDeletionBindingsOf(): OwnerDeletionBindingsPort {
  return { interruptedMediaBucketOf, pagedMediaBucketOf, pagedOauthNamespaceOf };
}
