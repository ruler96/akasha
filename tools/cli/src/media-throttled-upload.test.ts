import { MILLISECONDS_PER_SECOND } from '@akasha/client';
import { systemClock } from '@akasha/clock-adapters';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeImportServer, type FakeImportServer } from '../test/fakes/fake-import-server';
import { brainConnectionOf } from '../test/adapters/brain-connection';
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
const THROTTLED_UPLOAD_TEST_MILLISECONDS = 120 * MILLISECONDS_PER_SECOND;

const limits: MediaLimits = {
  singleMaxBytes: SINGLE_MAX_BYTES,
  partBytes: PART_BYTES,
};

let fake: FakeImportServer;
let server: Server;

beforeEach(async () => {
  fake = createFakeImportServer({});
  server = createServer(async (request: IncomingMessage, response) => {
    try {
      const body = await readThrottled({ request, bytesPerSecond: THROTTLED_BYTES_PER_SECOND });
      const answer = await fake.fetcher(`http://127.0.0.1${request.url}`, {
        method: request.method,
        headers: request.headers as Record<string, string>,
        body: new Uint8Array(body),
      });
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(Buffer.from(await answer.arrayBuffer()));
    } catch {
      response.destroy();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
});

async function readThrottled({ request, bytesPerSecond }: { request: IncomingMessage; bytesPerSecond: number }): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let tokens = 0;
  let lastMarkMilliseconds = Date.now();
  for await (const chunk of request) {
    const elapsedMilliseconds = Date.now() - lastMarkMilliseconds;
    tokens += (elapsedMilliseconds * bytesPerSecond) / MILLISECONDS_PER_SECOND - chunk.length;
    chunks.push(Buffer.from(chunk));
    if (tokens < 0) {
      await new Promise((resolve) => setTimeout(resolve, (-tokens * MILLISECONDS_PER_SECOND) / bytesPerSecond));
      tokens = 0;
    }
    lastMarkMilliseconds = Date.now();
  }
  return Buffer.concat(chunks);
}

describe('media upload over a throttled link', () => {
  it(
    'uploads a multipart file at 200 kB/s without tripping the size-scaled timeout',
    async () => {
      const { port } = server.address() as AddressInfo;
      const session: Session = { serverUrl: `http://127.0.0.1:${port}/mcp`, token: TOKEN };
      const file = await describeMemoryFile({
        bytes: Buffer.alloc(FILE_BYTES, 1),
        mime: 'application/octet-stream',
        digest: SHA256_RECORD_DIGEST,
      });
      const startedMilliseconds = Date.now();
      await uploadMedia({
        media: brainConnectionOf({ session, fetcher: (input, init) => fetch(input, init) }).media,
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
