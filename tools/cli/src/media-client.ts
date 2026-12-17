import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ExportRecordKind, MEDIA_MAX_BYTES } from '@akasha/core';
import { DIRECTORY_MODE, FILE_MODE, MEDIA_DIRECTORY, MEDIA_ROUTE_SEGMENT } from './constants';
import { assertAnswered, type Fetcher } from './protocol-client';
import { recordsOfKind, type ExportedRecord } from './records';
import type { Session } from './session';

export type MediaFile = { sha256: string; mime: string; path: string };

const HASH_ALGORITHM = 'sha256';
const DIGEST_ENCODING = 'hex';

function mediaAddress({ session, sha256 }: { session: Session; sha256: string }): string {
  return `${session.serverUrl.replace(/\/$/, '')}/${MEDIA_ROUTE_SEGMENT}/${sha256}`;
}

function authorization({ session }: { session: Session }): Record<string, string> {
  return { authorization: `Bearer ${session.token}` };
}

export async function hashFile({ path }: { path: string }): Promise<string> {
  const hash = createHash(HASH_ALGORITHM);
  await pipeline(createReadStream(path), hash);
  return hash.digest(DIGEST_ENCODING);
}

export async function describeMediaFile({ path, mime }: { path: string; mime: string }): Promise<MediaFile> {
  const { size } = await stat(path);
  if (size > MEDIA_MAX_BYTES) throw new Error(`${path} is larger than ${MEDIA_MAX_BYTES} bytes`);
  return { sha256: await hashFile({ path }), mime, path };
}

export async function uploadMedia({ session, fetcher, file }: { session: Session; fetcher: Fetcher; file: MediaFile }): Promise<void> {
  const bytes = await readFile(file.path);
  const response = await fetcher(mediaAddress({ session, sha256: file.sha256 }), {
    method: 'PUT',
    headers: { ...authorization({ session }), 'content-type': file.mime, 'content-length': String(bytes.length) },
    body: bytes,
  });
  assertAnswered({ response });
}

export async function downloadExportMedia({
  session,
  fetcher,
  directory,
  records,
}: {
  session: Session;
  fetcher: Fetcher;
  directory: string;
  records: ExportedRecord[];
}): Promise<void> {
  const hashes = [...new Set(recordsOfKind({ records, kind: ExportRecordKind.SourceMedia }).map((entry) => entry.sha256))];
  const target = join(directory, MEDIA_DIRECTORY);
  await mkdir(target, { recursive: true, mode: DIRECTORY_MODE });
  await chmod(target, DIRECTORY_MODE);
  await Promise.all(
    hashes.map(async (sha256) => {
      const response = await fetcher(mediaAddress({ session, sha256 }), { headers: authorization({ session }) });
      assertAnswered({ response });
      const bytes = Buffer.from(await response.arrayBuffer());
      const received = createHash(HASH_ALGORITHM).update(bytes).digest(DIGEST_ENCODING);
      if (received !== sha256) throw new Error(`Media ${sha256} arrived altered`);
      const file = join(target, sha256);
      await writeFile(file, bytes, { mode: FILE_MODE });
      await chmod(file, FILE_MODE);
    }),
  );
}
