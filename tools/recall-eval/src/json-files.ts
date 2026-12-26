import { dirname } from 'node:path';
import type { z } from 'zod';
import { DIRECTORY_MODE, FILE_MODE, SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { JSON_INDENT, LINE_SEPARATOR } from './constants';

export async function readJsonLines<Schema extends z.ZodType>({
  fileSystem,
  path,
  schema,
}: {
  fileSystem: FileSystem;
  path: string;
  schema: Schema;
}): Promise<z.infer<Schema>[]> {
  const text = await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
  return text
    .split(LINE_SEPARATOR)
    .filter((line) => line.length > 0)
    .map((line) => schema.parse(JSON.parse(line)));
}

export async function readJsonFile<Schema extends z.ZodType>({
  fileSystem,
  path,
  schema,
}: {
  fileSystem: FileSystem;
  path: string;
  schema: Schema;
}): Promise<z.infer<Schema>> {
  return schema.parse(JSON.parse(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })));
}

export async function writePrivateFile({
  fileSystem,
  path,
  content,
}: {
  fileSystem: FileSystem;
  path: string;
  content: string;
}): Promise<void> {
  await fileSystem.makeDirectory({ path: dirname(path), mode: DIRECTORY_MODE });
  const temporaryPath = `${path}.tmp`;
  await fileSystem.writeText({
    path: temporaryPath,
    text: content,
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
  await fileSystem.setMode({ path: temporaryPath, mode: FILE_MODE });
  await fileSystem.rename({ from: temporaryPath, to: path });
}

export function jsonLinesOf({ items }: { items: unknown[] }): string {
  return items.map((item) => `${JSON.stringify(item)}${LINE_SEPARATOR}`).join('');
}

export function prettyJsonOf({ value }: { value: unknown }): string {
  return `${JSON.stringify(value, null, JSON_INDENT)}${LINE_SEPARATOR}`;
}
