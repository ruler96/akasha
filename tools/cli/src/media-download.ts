import { DIRECTORY_MODE, FILE_MODE, assertAnswered, recordsOfKind, timedInit, type ExportedRecord, type Fetcher } from '@akasha/client';
import { createHash, type Hash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { chmod, mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { finished, pipeline } from 'node:stream/promises';
import { ExportRecordKind, OutputTextKey } from '@akasha/core';
import { CommandFailure } from './command-failure';
import { MEDIA_DIRECTORY, MEDIA_DOWNLOAD_CONCURRENCY, MEDIA_DOWNLOAD_PHASE } from './constants';
import { DIGEST_ENCODING, HASH_ALGORITHM } from './media-file';
import { authorization, DEFAULT_MEDIA_LIMITS, mediaAddress, transferTimeoutOf } from './media-client';
import { ProgressUnit, type ProgressReporter } from './progress';
import type { Session } from './session';
import { runWorkerPool } from './worker-pool';

const PARTIAL_SUFFIX = '.partial';
const EXCLUSIVE_CREATE_FLAG = 'wx';

function hashingOf({ hash }: { hash: Hash }): (source: AsyncIterable<Uint8Array>) => AsyncGenerator<Uint8Array> {
  return async function* hashing(source) {
    for await (const chunk of source) {
      hash.update(chunk);
      yield chunk;
    }
  };
}

async function writeVerifiedDownload({ response, sha256, file }: { response: Response; sha256: string; file: string }): Promise<void> {
  if (response.body === null) throw new CommandFailure({ key: OutputTextKey.MediaArrivedEmpty, values: { sha256 } });
  const partial = `${file}${PARTIAL_SUFFIX}`;
  const hash = createHash(HASH_ALGORITHM);
  await rm(partial, { force: true });
  const output = createWriteStream(partial, { mode: FILE_MODE, flags: EXCLUSIVE_CREATE_FLAG });
  try {
    await pipeline(response.body, hashingOf({ hash }), output);
  } catch (error) {
    await finished(output).catch(() => undefined);
    await rm(partial, { force: true });
    throw error;
  }
  if (hash.digest(DIGEST_ENCODING) !== sha256) {
    await rm(partial, { force: true });
    throw new CommandFailure({ key: OutputTextKey.MediaArrivedAltered, values: { sha256 } });
  }
  await rename(partial, file);
  await chmod(file, FILE_MODE);
}

export async function downloadExportMedia({
  session,
  fetcher,
  directory,
  records,
  progress,
}: {
  session: Session;
  fetcher: Fetcher;
  directory: string;
  records: ExportedRecord[];
  progress: ProgressReporter;
}): Promise<void> {
  const media = [...new Map(recordsOfKind({ records, kind: ExportRecordKind.SourceMedia }).map((entry) => [entry.sha256, entry])).values()];
  const target = join(directory, MEDIA_DIRECTORY);
  await mkdir(target, { recursive: true, mode: DIRECTORY_MODE });
  await chmod(target, DIRECTORY_MODE);
  const downloaded = { count: 0 };
  await runWorkerPool({
    items: media,
    size: MEDIA_DOWNLOAD_CONCURRENCY,
    work: async ({ sha256, size }) => {
      const response = await fetcher(
        mediaAddress({ session, sha256 }),
        timedInit({
          init: { headers: authorization({ session }) },
          timeoutMilliseconds: transferTimeoutOf({ base: DEFAULT_MEDIA_LIMITS.requestBaseMilliseconds, bytes: size }),
        }),
      );
      await assertAnswered({ response });
      await writeVerifiedDownload({ response, sha256, file: join(target, sha256) });
      downloaded.count += 1;
      progress.update({
        phase: MEDIA_DOWNLOAD_PHASE,
        unit: ProgressUnit.Files,
        done: downloaded.count,
        total: media.length,
        alreadyDone: 0,
      });
    },
  });
}
