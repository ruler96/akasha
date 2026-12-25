import { FILE_MODE, exportPageSchema, type ExportedPage } from '@akasha/client';
import { basename, dirname, join } from 'node:path';
import { PARTIAL_EXPORT_SUFFIX, PARTIAL_REPAIR_SUFFIX } from './constants';
import { isMissingFile } from './file-errors';
import { CommandFailure } from './command-failure';
import { OutputTextKey } from '@akasha/core';
import { SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';

const LINE_END = '\n';

export function partialExportPathOf({ directory }: { directory: string }): string {
  return join(dirname(directory), `${basename(directory)}${PARTIAL_EXPORT_SUFFIX}`);
}

async function readTextIfPresent({ path, fileSystem }: { path: string; fileSystem: FileSystem }): Promise<string | null> {
  try {
    return await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Refuse });
  } catch (error) {
    if (isMissingFile({ error })) return null;
    throw error;
  }
}

export async function readPartialPages({ path, fileSystem }: { path: string; fileSystem: FileSystem }): Promise<ExportedPage[]> {
  const content = await readTextIfPresent({ path, fileSystem });
  if (content === null) return [];
  await fileSystem.setMode({ path, mode: FILE_MODE });
  const completeLines = content.split(LINE_END).slice(0, -1);
  const isTornLastLine = !content.endsWith(LINE_END);
  if (isTornLastLine) await repairPartialFile({ path, completeLines, fileSystem });
  return completeLines.map((line) => pageOfLine({ line }));
}

async function repairPartialFile({
  path,
  completeLines,
  fileSystem,
}: {
  path: string;
  completeLines: string[];
  fileSystem: FileSystem;
}): Promise<void> {
  const repairPath = `${path}${PARTIAL_REPAIR_SUFFIX}`;
  await fileSystem.writeText({
    path: repairPath,
    text: completeLines.map((line) => `${line}${LINE_END}`).join(''),
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Refuse,
  });
  await fileSystem.rename({ from: repairPath, to: path });
}

function pageOfLine({ line }: { line: string }): ExportedPage {
  try {
    return exportPageSchema.parse(JSON.parse(line));
  } catch {
    throw new CommandFailure({ key: OutputTextKey.PartialExportUnreadable, values: {} });
  }
}

export async function appendPartialPage({
  path,
  page,
  fileSystem,
}: {
  path: string;
  page: ExportedPage;
  fileSystem: FileSystem;
}): Promise<void> {
  await fileSystem.makeDirectory({ path: dirname(path), mode: null });
  await fileSystem.writeText({
    path,
    text: `${JSON.stringify(page)}${LINE_END}`,
    mode: FILE_MODE,
    disposition: WriteDisposition.Append,
    symlinkPolicy: SymlinkPolicy.Refuse,
  });
}

export async function removePartialExport({ path, fileSystem }: { path: string; fileSystem: FileSystem }): Promise<void> {
  await fileSystem.remove({ path });
}
