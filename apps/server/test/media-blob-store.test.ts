import { env } from 'cloudflare:test';
import { MediaBlobOutcomeKind, type MediaBlobStore } from '@akasha/core';
import { describe, expect, it, vi } from 'vitest';
import { storeMediaBlob } from '../src/media-blob-store';
import { r2MediaBlobStoreOf } from '../src/media-blob-store';
import { mediaKeyOf, ownerObjectsPrefixOf } from '../src/media-key';

const OWNER_ID = 'owner-blob-a';
const OTHER_OWNER_ID = 'owner-blob-b';
const SHA256 = 'a'.repeat(64);
const BYTES = new TextEncoder().encode('blob bytes');
const MIME = 'image/png';

function storeOf({ ownerId }: { ownerId: string }) {
  return r2MediaBlobStoreOf({ bucket: env.MEDIA, ownerId });
}

describe('r2MediaBlobStore', () => {
  it('writes under the owner key and reports the stored size', async () => {
    const outcome = await storeOf({ ownerId: OWNER_ID }).write({ sha256: SHA256, mime: MIME, body: BYTES.buffer, size: BYTES.byteLength });
    expect(outcome).toEqual({ kind: MediaBlobOutcomeKind.Stored, size: BYTES.byteLength });
    expect(await env.MEDIA.head(mediaKeyOf({ ownerId: OWNER_ID, sha256: SHA256 }))).not.toBeNull();
  });

  it('reports a checksum mismatch as a mismatch, not a failure', async () => {
    const wrongDigest = 'b'.repeat(64);
    const outcome = await storeOf({ ownerId: OWNER_ID }).write({ sha256: wrongDigest, mime: MIME, body: BYTES.buffer, size: BYTES.byteLength });
    expect(outcome).toEqual({ kind: MediaBlobOutcomeKind.Mismatch });
  });

  it('reports any other write rejection as a failure', async () => {
    const put = vi.spyOn(env.MEDIA, 'put').mockRejectedValueOnce(new Error('put: connection reset'));
    const outcome = await storeOf({ ownerId: OWNER_ID }).write({ sha256: SHA256, mime: MIME, body: BYTES.buffer, size: BYTES.byteLength });
    put.mockRestore();
    expect(outcome).toEqual({ kind: MediaBlobOutcomeKind.Failed });
  });

  it('reads null for a missing object and the bytes for a stored one', async () => {
    const store = storeOf({ ownerId: OWNER_ID });
    expect(await store.read({ sha256: SHA256 })).toBeNull();
    await store.write({ sha256: SHA256, mime: MIME, body: BYTES.buffer, size: BYTES.byteLength });
    const stored = await store.read({ sha256: SHA256 });
    expect(stored === null ? null : new Uint8Array(stored)).toEqual(BYTES);
  });

  it('deletes only the owner objects when the owner is erased', async () => {
    await storeOf({ ownerId: OWNER_ID }).write({ sha256: SHA256, mime: MIME, body: BYTES.buffer, size: BYTES.byteLength });
    await storeOf({ ownerId: OTHER_OWNER_ID }).write({ sha256: SHA256, mime: MIME, body: BYTES.buffer, size: BYTES.byteLength });
    expect(await storeOf({ ownerId: OWNER_ID }).count()).toBe(1);
    expect(await storeOf({ ownerId: OWNER_ID }).deleteAll()).toBe(1);
    expect(await storeOf({ ownerId: OWNER_ID }).count()).toBe(0);
    expect(await env.MEDIA.head(`${ownerObjectsPrefixOf({ ownerId: OTHER_OWNER_ID })}media/${SHA256}`)).toBeNull();
    expect(await storeOf({ ownerId: OTHER_OWNER_ID }).count()).toBe(1);
  });
});

describe('storeMediaBlob', () => {
  function fakeStoreOf({ outcome, deleted }: { outcome: MediaBlobOutcomeKind; deleted: string[] }): MediaBlobStore {
    return {
      read: vi.fn<MediaBlobStore['read']>(),
      readRange: vi.fn<MediaBlobStore['readRange']>(),
      write: vi.fn<MediaBlobStore['write']>(async () =>
        outcome === MediaBlobOutcomeKind.Stored ? { kind: MediaBlobOutcomeKind.Stored, size: BYTES.byteLength } : { kind: outcome },
      ),
      delete: vi.fn<MediaBlobStore['delete']>(async ({ sha256 }) => {
        deleted.push(sha256);
      }),
      count: vi.fn<MediaBlobStore['count']>(),
      deleteAll: vi.fn<MediaBlobStore['deleteAll']>(),
    };
  }

  it('registers the stored blob and keeps it', async () => {
    const deleted: string[] = [];
    const register = vi.fn(async () => undefined);
    const outcome = await storeMediaBlob({
      blobs: fakeStoreOf({ outcome: MediaBlobOutcomeKind.Stored, deleted }),
      sha256: SHA256,
      mime: MIME,
      body: BYTES.buffer,
      size: BYTES.byteLength,
      register,
    });
    expect(outcome).toEqual({ kind: MediaBlobOutcomeKind.Stored, size: BYTES.byteLength });
    expect(register).toHaveBeenCalledOnce();
    expect(deleted).toEqual([]);
  });

  it('deletes the stored blob when registration fails', async () => {
    const deleted: string[] = [];
    await expect(
      storeMediaBlob({
        blobs: fakeStoreOf({ outcome: MediaBlobOutcomeKind.Stored, deleted }),
        sha256: SHA256,
        mime: MIME,
        body: BYTES.buffer,
        size: BYTES.byteLength,
        register: async () => {
          throw new Error('register failed');
        },
      }),
    ).rejects.toThrow('register failed');
    expect(deleted).toEqual([SHA256]);
  });

  it('does not register when the write does not store', async () => {
    const deleted: string[] = [];
    const register = vi.fn(async () => undefined);
    const outcome = await storeMediaBlob({
      blobs: fakeStoreOf({ outcome: MediaBlobOutcomeKind.Mismatch, deleted }),
      sha256: SHA256,
      mime: MIME,
      body: BYTES.buffer,
      size: BYTES.byteLength,
      register,
    });
    expect(outcome).toEqual({ kind: MediaBlobOutcomeKind.Mismatch });
    expect(register).not.toHaveBeenCalled();
  });
});
