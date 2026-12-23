import { FILE_MODE, exportPageSchema, type ExportedPage } from '@akasha/client';
import { constants } from 'node:fs';
import { appendFile, chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { PARTIAL_EXPORT_SUFFIX, PARTIAL_REPAIR_SUFFIX } from './constants';
import { isMissingFile } from './file-errors';
import { CommandFailure } from './command-failure';
import { OutputTextKey } from '@akasha/core';

const LINE_END = '\n';
const READ_NO_FOLLOW_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW;
const WRITE_NO_FOLLOW_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW;
const APPEND_NO_FOLLOW_FLAGS = constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW;

export function partialExportPathOf({ directory }: { directory: string }): string {
  return join(dirname(directory), `${basename(directory)}${PARTIAL_EXPORT_SUFFIX}`);
}

async function readTextIfPresent({ path }: { path: string }): Promise<string | null> {
  try {
    return await readFile(path, { encoding: 'utf8', flag: READ_NO_FOLLOW_FLAGS });
  } catch (error) {
    if (isMissingFile({ error })) return null;
    throw error;
  }
}

export async function readPartialPages({ path }: { path: string }): Promise<ExportedPage[]> {
  const content = await readTextIfPresent({ path });
  if (content === null) return [];
  await chmod(path, FILE_MODE);
  const completeLines = content.split(LINE_END).slice(0, -1);
  const isTornLastLine = !content.endsWith(LINE_END);
  if (isTornLastLine) await repairPartialFile({ path, completeLines });
  return completeLines.map((line) => pageOfLine({ line }));
}

async function repairPartialFile({ path, completeLines }: { path: string; completeLines: string[] }): Promise<void> {
  const repairPath = `${path}${PARTIAL_REPAIR_SUFFIX}`;
  await writeFile(repairPath, completeLines.map((line) => `${line}${LINE_END}`).join(''), {
    mode: FILE_MODE,
    flag: WRITE_NO_FOLLOW_FLAGS,
  });
  await rename(repairPath, path);
}

function pageOfLine({ line }: { line: string }): ExportedPage {
  try {
    return exportPageSchema.parse(JSON.parse(line));
  } catch {
    throw new CommandFailure({ key: OutputTextKey.PartialExportUnreadable, values: {} });
  }
}

export async function appendPartialPage({ path, page }: { path: string; page: ExportedPage }): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(page)}${LINE_END}`, { mode: FILE_MODE, flag: APPEND_NO_FOLLOW_FLAGS });
}

export async function removePartialExport({ path }: { path: string }): Promise<void> {
  await rm(path, { force: true });
}
