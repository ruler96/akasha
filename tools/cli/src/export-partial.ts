import { appendFile, chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { FILE_MODE, PARTIAL_EXPORT_SUFFIX, PARTIAL_EXPORT_UNREADABLE_MESSAGE } from './constants';
import { isMissingFile } from './file-errors';
import { exportPageSchema, type ExportedPage } from './records';

const LINE_END = '\n';

export function partialExportPathOf({ directory }: { directory: string }): string {
  return join(dirname(directory), `${basename(directory)}${PARTIAL_EXPORT_SUFFIX}`);
}

async function readTextIfPresent({ path }: { path: string }): Promise<string | null> {
  try {
    return await readFile(path, 'utf8');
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
  if (isTornLastLine) await writeFile(path, completeLines.map((line) => `${line}${LINE_END}`).join(''), { mode: FILE_MODE });
  return completeLines.map((line) => pageOfLine({ line }));
}

function pageOfLine({ line }: { line: string }): ExportedPage {
  try {
    return exportPageSchema.parse(JSON.parse(line));
  } catch {
    throw new Error(PARTIAL_EXPORT_UNREADABLE_MESSAGE);
  }
}

export async function appendPartialPage({ path, page }: { path: string; page: ExportedPage }): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await appendFile(path, `${JSON.stringify(page)}${LINE_END}`, { mode: FILE_MODE });
}

export async function removePartialExport({ path }: { path: string }): Promise<void> {
  await rm(path, { force: true });
}
