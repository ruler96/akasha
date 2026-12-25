import { DIRECTORY_MODE, FILE_MODE } from '@akasha/client';
import { dirname, join } from 'node:path';
import type { ExportRecordKind } from '@akasha/core';
import { ExportFileName, TEMPORARY_DIRECTORY_PREFIX } from './constants';
import type { ExportFile } from './export-files';
import { isMissingFile } from './file-errors';
import { CommandFailure } from './command-failure';
import { OutputTextKey } from '@akasha/core';
import { SymlinkPolicy, WriteDisposition, type FileSystem, type RecordDigestPort } from '@akasha/core';

type ManifestFile = { path: string; sha256: string; bytes: number };
export type Manifest = { counts: Record<ExportRecordKind, number>; files: ManifestFile[] };

const MANIFEST_INDENT = 2;

async function isNonEmptyDirectory({ directory, fileSystem }: { directory: string; fileSystem: FileSystem }): Promise<boolean> {
  try {
    return (await fileSystem.listNames({ path: directory })).length > 0;
  } catch (error) {
    if (isMissingFile({ error })) return false;
    throw error;
  }
}

export async function assertWritable({
  directory,
  force,
  fileSystem,
}: {
  directory: string;
  force: boolean;
  fileSystem: FileSystem;
}): Promise<void> {
  const isBlocked = !force && (await isNonEmptyDirectory({ directory, fileSystem }));
  if (isBlocked) throw new CommandFailure({ key: OutputTextKey.ExportDirectoryNotEmpty, values: { directory } });
}

async function manifestOf({
  files,
  counts,
  digest,
}: {
  files: ExportFile[];
  counts: Record<ExportRecordKind, number>;
  digest: RecordDigestPort;
}): Promise<Manifest> {
  return {
    counts,
    files: await Promise.all(
      files.map(async (file) => ({
        path: file.path,
        sha256: await digest.digestOf({ text: file.content }),
        bytes: Buffer.byteLength(file.content),
      })),
    ),
  };
}

async function writeSecureFile({ root, file, fileSystem }: { root: string; file: ExportFile; fileSystem: FileSystem }): Promise<void> {
  const target = join(root, file.path);
  await fileSystem.makeDirectory({ path: dirname(target), mode: DIRECTORY_MODE });
  await fileSystem.writeText({
    path: target,
    text: file.content,
    mode: FILE_MODE,
    disposition: WriteDisposition.ExclusiveCreate,
    symlinkPolicy: SymlinkPolicy.Refuse,
  });
  await fileSystem.setMode({ path: target, mode: FILE_MODE });
}

async function secureDirectories({
  root,
  files,
  fileSystem,
}: {
  root: string;
  files: ExportFile[];
  fileSystem: FileSystem;
}): Promise<void> {
  const directories = new Set(
    files.flatMap((file) => {
      const segments = dirname(file.path)
        .split('/')
        .filter((segment) => segment !== '.');
      return segments.map((_, index) => join(root, ...segments.slice(0, index + 1)));
    }),
  );
  await Promise.all([...directories].map((directory) => fileSystem.setMode({ path: directory, mode: DIRECTORY_MODE })));
}

export async function writeExportDirectory({
  directory,
  files,
  counts,
  force,
  fileSystem,
  digest,
}: {
  directory: string;
  files: ExportFile[];
  counts: Record<ExportRecordKind, number>;
  force: boolean;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
}): Promise<Manifest> {
  await assertWritable({ directory, force, fileSystem });
  const manifest = await manifestOf({ files, counts, digest });
  const manifestFile: ExportFile = { path: ExportFileName.Manifest, content: JSON.stringify(manifest, null, MANIFEST_INDENT) };
  const parent = dirname(directory);
  await fileSystem.makeDirectory({ path: parent, mode: null });
  const staging = await fileSystem.makeTemporaryDirectory({ parent, prefix: TEMPORARY_DIRECTORY_PREFIX });
  try {
    await fileSystem.setMode({ path: staging, mode: DIRECTORY_MODE });
    await Promise.all([...files, manifestFile].map((file) => writeSecureFile({ root: staging, file, fileSystem })));
    await secureDirectories({ root: staging, files, fileSystem });
    await fileSystem.removeTree({ path: directory });
    await fileSystem.rename({ from: staging, to: directory });
  } catch (error) {
    await fileSystem.removeTree({ path: staging });
    throw error;
  }
  return manifest;
}
