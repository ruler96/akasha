import { recordsOfKind, type ExportedRecord } from '@akasha/client';
import { join } from 'node:path';
import {
  DigestAlgorithm,
  ExportRecordKind,
  OutputTextKey,
  SymlinkPolicy,
  WriteDisposition,
  type FileSystem,
  DIRECTORY_MODE,
  FILE_MODE,
  type MediaTransferPort,
} from '@akasha/core';
import { CommandFailure } from './command-failure';
import { MEDIA_DIRECTORY, MEDIA_DOWNLOAD_CONCURRENCY, MEDIA_DOWNLOAD_PHASE } from './constants';
import { ProgressUnit } from './progress';
import { runWorkerPool } from './worker-pool';
import type { ProgressReporter } from './progress-reporter-port';

const PARTIAL_SUFFIX = '.partial';
async function writeVerifiedDownload({
  body,
  sha256,
  file,
  fileSystem,
}: {
  body: ReadableStream<Uint8Array> | null;
  sha256: string;
  file: string;
  fileSystem: FileSystem;
}): Promise<void> {
  if (body === null) throw new CommandFailure({ key: OutputTextKey.MediaArrivedEmpty, values: { sha256 } });
  const partial = `${file}${PARTIAL_SUFFIX}`;
  const write = ({ bytes, disposition }: { bytes: Uint8Array; disposition: WriteDisposition }): Promise<void> =>
    fileSystem.writeBytes({ path: partial, bytes, mode: FILE_MODE, disposition, symlinkPolicy: SymlinkPolicy.Refuse });
  await fileSystem.remove({ path: partial });
  await write({ bytes: new Uint8Array(), disposition: WriteDisposition.ExclusiveCreate });
  try {
    for await (const chunk of body) {
      await write({ bytes: chunk, disposition: WriteDisposition.Append });
    }
  } catch (error) {
    await fileSystem.remove({ path: partial });
    throw error;
  }
  if ((await fileSystem.digestOf({ path: partial, algorithm: DigestAlgorithm.Sha256 })) !== sha256) {
    await fileSystem.remove({ path: partial });
    throw new CommandFailure({ key: OutputTextKey.MediaArrivedAltered, values: { sha256 } });
  }
  await fileSystem.rename({ from: partial, to: file });
  await fileSystem.setMode({ path: file, mode: FILE_MODE });
}

export async function downloadExportMedia({
  media,
  directory,
  records,
  progress,
  fileSystem,
}: {
  media: MediaTransferPort;
  directory: string;
  records: ExportedRecord[];
  progress: ProgressReporter;
  fileSystem: FileSystem;
}): Promise<void> {
  const sourceMedia = [
    ...new Map(recordsOfKind({ records, kind: ExportRecordKind.SourceMedia }).map((entry) => [entry.sha256, entry])).values(),
  ];
  const target = join(directory, MEDIA_DIRECTORY);
  await fileSystem.makeDirectory({ path: target, mode: DIRECTORY_MODE });
  await fileSystem.setMode({ path: target, mode: DIRECTORY_MODE });
  const downloaded = { count: 0 };
  await runWorkerPool({
    items: sourceMedia,
    size: MEDIA_DOWNLOAD_CONCURRENCY,
    work: async ({ sha256, size }) => {
      const body = await media.openMedia({ sha256, size });
      await writeVerifiedDownload({ body, sha256, file: join(target, sha256), fileSystem });
      downloaded.count += 1;
      progress.update({
        phase: MEDIA_DOWNLOAD_PHASE,
        unit: ProgressUnit.Files,
        done: downloaded.count,
        total: sourceMedia.length,
        alreadyDone: 0,
      });
    },
  });
}
