import { DIRECTORY_MODE, FILE_MODE, assertAnswered, recordsOfKind, timedInit, type ExportedRecord, type Fetcher } from '@akasha/client';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { ExportRecordKind, OutputTextKey, SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { CommandFailure } from './command-failure';
import { MEDIA_DIRECTORY, MEDIA_DOWNLOAD_CONCURRENCY, MEDIA_DOWNLOAD_PHASE } from './constants';
import { DIGEST_ENCODING, HASH_ALGORITHM } from './media-file';
import { authorization, DEFAULT_MEDIA_LIMITS, mediaAddress, transferTimeoutOf } from './media-client';
import { ProgressUnit, type ProgressReporter } from './progress';
import type { Session } from './session';
import { runWorkerPool } from './worker-pool';

const PARTIAL_SUFFIX = '.partial';
async function writeVerifiedDownload({
  response,
  sha256,
  file,
  fileSystem,
}: {
  response: Response;
  sha256: string;
  file: string;
  fileSystem: FileSystem;
}): Promise<void> {
  if (response.body === null) throw new CommandFailure({ key: OutputTextKey.MediaArrivedEmpty, values: { sha256 } });
  const partial = `${file}${PARTIAL_SUFFIX}`;
  const hash = createHash(HASH_ALGORITHM);
  const write = ({ bytes, disposition }: { bytes: Uint8Array; disposition: WriteDisposition }): Promise<void> =>
    fileSystem.writeBytes({ path: partial, bytes, mode: FILE_MODE, disposition, symlinkPolicy: SymlinkPolicy.Refuse });
  await fileSystem.remove({ path: partial });
  await write({ bytes: new Uint8Array(), disposition: WriteDisposition.ExclusiveCreate });
  try {
    for await (const chunk of response.body) {
      hash.update(chunk);
      await write({ bytes: chunk, disposition: WriteDisposition.Append });
    }
  } catch (error) {
    await fileSystem.remove({ path: partial });
    throw error;
  }
  if (hash.digest(DIGEST_ENCODING) !== sha256) {
    await fileSystem.remove({ path: partial });
    throw new CommandFailure({ key: OutputTextKey.MediaArrivedAltered, values: { sha256 } });
  }
  await fileSystem.rename({ from: partial, to: file });
  await fileSystem.setMode({ path: file, mode: FILE_MODE });
}

export async function downloadExportMedia({
  session,
  fetcher,
  directory,
  records,
  progress,
  fileSystem,
}: {
  session: Session;
  fetcher: Fetcher;
  directory: string;
  records: ExportedRecord[];
  progress: ProgressReporter;
  fileSystem: FileSystem;
}): Promise<void> {
  const media = [...new Map(recordsOfKind({ records, kind: ExportRecordKind.SourceMedia }).map((entry) => [entry.sha256, entry])).values()];
  const target = join(directory, MEDIA_DIRECTORY);
  await fileSystem.makeDirectory({ path: target, mode: DIRECTORY_MODE });
  await fileSystem.setMode({ path: target, mode: DIRECTORY_MODE });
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
      await writeVerifiedDownload({ response, sha256, file: join(target, sha256), fileSystem });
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
