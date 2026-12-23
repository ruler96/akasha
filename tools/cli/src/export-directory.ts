import { DIRECTORY_MODE, FILE_MODE } from '@akasha/client';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ExportRecordKind } from '@akasha/core';
import { ExportFileName, TEMPORARY_DIRECTORY_PREFIX } from './constants';
import type { ExportFile } from './export-files';
import { isMissingFile } from './file-errors';
import { CommandFailure } from './command-failure';
import { OutputTextKey } from '@akasha/core';

type ManifestFile = { path: string; sha256: string; bytes: number };
export type Manifest = { counts: Record<ExportRecordKind, number>; files: ManifestFile[] };

const MANIFEST_INDENT = 2;

async function isNonEmptyDirectory({ directory }: { directory: string }): Promise<boolean> {
  try {
    return (await readdir(directory)).length > 0;
  } catch (error) {
    if (isMissingFile({ error })) return false;
    throw error;
  }
}

export async function assertWritable({ directory, force }: { directory: string; force: boolean }): Promise<void> {
  const isBlocked = !force && (await isNonEmptyDirectory({ directory }));
  if (isBlocked) throw new CommandFailure({ key: OutputTextKey.ExportDirectoryNotEmpty, values: { directory } });
}

function manifestOf({ files, counts }: { files: ExportFile[]; counts: Record<ExportRecordKind, number> }): Manifest {
  return {
    counts,
    files: files.map((file) => ({
      path: file.path,
      sha256: createHash('sha256').update(file.content).digest('hex'),
      bytes: Buffer.byteLength(file.content),
    })),
  };
}

async function writeSecureFile({ root, file }: { root: string; file: ExportFile }): Promise<void> {
  const target = join(root, file.path);
  await mkdir(dirname(target), { recursive: true, mode: DIRECTORY_MODE });
  await writeFile(target, file.content, { mode: FILE_MODE, flag: 'wx' });
  await chmod(target, FILE_MODE);
}

async function secureDirectories({ root, files }: { root: string; files: ExportFile[] }): Promise<void> {
  const directories = new Set(
    files.flatMap((file) => {
      const segments = dirname(file.path)
        .split('/')
        .filter((segment) => segment !== '.');
      return segments.map((_, index) => join(root, ...segments.slice(0, index + 1)));
    }),
  );
  await Promise.all([...directories].map((directory) => chmod(directory, DIRECTORY_MODE)));
}

export async function writeExportDirectory({
  directory,
  files,
  counts,
  force,
}: {
  directory: string;
  files: ExportFile[];
  counts: Record<ExportRecordKind, number>;
  force: boolean;
}): Promise<Manifest> {
  await assertWritable({ directory, force });
  const manifest = manifestOf({ files, counts });
  const manifestFile: ExportFile = { path: ExportFileName.Manifest, content: JSON.stringify(manifest, null, MANIFEST_INDENT) };
  const parent = dirname(directory);
  await mkdir(parent, { recursive: true });
  const staging = await mkdtemp(join(parent, TEMPORARY_DIRECTORY_PREFIX));
  try {
    await chmod(staging, DIRECTORY_MODE);
    await Promise.all([...files, manifestFile].map((file) => writeSecureFile({ root: staging, file })));
    await secureDirectories({ root: staging, files });
    await rm(directory, { recursive: true, force: true });
    await rename(staging, directory);
  } catch (error) {
    await rm(staging, { recursive: true, force: true });
    throw error;
  }
  return manifest;
}
