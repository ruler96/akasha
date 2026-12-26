import { MILLISECONDS_PER_SECOND } from '@akasha/client';
import { ListenerLifetime, PortBinding } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeImportServer, type FakeImportServer } from '../test/fakes/fake-import-server';
import { cliBrainPortsOf } from './cli-wiring';
import { TOKEN } from '../test/fakes/fake-server';
import { describeMemoryFile } from './media-file';
import { uploadMedia } from './media-client';

import { createFakeFileSystem } from '../../../libs/core/test/fake-file-system';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';
import type { MediaLimits } from './types/media-client.types';
import type { Session } from './types/session.types';

const THROTTLED_BYTES_PER_SECOND = 200 * 1000;
const MINIMUM_THROTTLED_MILLISECONDS = 5 * MILLISECONDS_PER_SECOND;
const FILE_BYTES = 8 * 1000 * 1000;
const PART_BYTES = 2 * 1000 * 1000;
const SINGLE_MAX_BYTES = 1000 * 1000;
const FORWARDED_HEADERS = ['authorization', 'content-type', 'content-length'];
const THROTTLED_UPLOAD_TEST_MILLISECONDS = 120 * MILLISECONDS_PER_SECOND;

const limits: MediaLimits = {
  singleMaxBytes: SINGLE_MAX_BYTES,
  partBytes: PART_BYTES,
};

let fake: FakeImportServer;
let server: { port: number; close: () => void };

beforeEach(async () => {
  fake = createFakeImportServer({});
  server = await nodeLoopbackListener()({
    lifetime: { kind: ListenerLifetime.UntilClosed },
    binding: { kind: PortBinding.AnyFree },
    onRequest: async ({ method, url, headerOf, bytes }) => {
      await new Promise((resolve) => setTimeout(resolve, (bytes.length * MILLISECONDS_PER_SECOND) / THROTTLED_BYTES_PER_SECOND));
      const answer = await fake.fetcher(`http://127.0.0.1${url.pathname}${url.search}`, {
        method,
        headers: headersOf({ headerOf }),
        body: new Uint8Array(bytes),
      });
      return { status: answer.status, text: await answer.text() };
    },
  });
});

afterEach(() => {
  server.close();
});

function headersOf({ headerOf }: { headerOf: (name: string) => string | null }): Record<string, string> {
  return Object.fromEntries(FORWARDED_HEADERS.flatMap((name) => (headerOf(name) === null ? [] : [[name, String(headerOf(name))]])));
}

describe('media upload over a throttled link', () => {
  it(
    'uploads a multipart file at 200 kB/s without tripping the size-scaled timeout',
    async () => {
      const session: Session = { serverUrl: `http://127.0.0.1:${server.port}/mcp`, token: TOKEN };
      const file = await describeMemoryFile({
        bytes: Buffer.alloc(FILE_BYTES, 1),
        mime: 'application/octet-stream',
        digest: SHA256_RECORD_DIGEST,
      });
      const startedMilliseconds = Date.now();
      await uploadMedia({
        media: cliBrainPortsOf({ session, fetcher: (input, init) => fetch(input, init) }).brain.media,
        file,
        limits,
        resume: null,
        checkpoint: async () => undefined,
        fileSystem: createFakeFileSystem({ clock: systemClock.now }),
      });
      const elapsedMilliseconds = Date.now() - startedMilliseconds;
      expect(elapsedMilliseconds).toBeGreaterThan(MINIMUM_THROTTLED_MILLISECONDS);
      expect(fake.media.has(file.sha256)).toBe(true);
      expect(fake.partUploads).toHaveLength(FILE_BYTES / PART_BYTES);
    },
    THROTTLED_UPLOAD_TEST_MILLISECONDS,
  );
});
