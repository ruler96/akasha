import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { z } from 'zod';
import { DIRECTORY_MODE, FILE_MODE } from '@akasha/cli/src/constants';
import { JSON_INDENT, LINE_SEPARATOR } from './constants';

export async function readJsonLines<Schema extends z.ZodType>({
  path,
  schema,
}: {
  path: string;
  schema: Schema;
}): Promise<z.infer<Schema>[]> {
  const text = await readFile(path, 'utf8');
  return text
    .split(LINE_SEPARATOR)
    .filter((line) => line.length > 0)
    .map((line) => schema.parse(JSON.parse(line)));
}

export async function readJsonFile<Schema extends z.ZodType>({ path, schema }: { path: string; schema: Schema }): Promise<z.infer<Schema>> {
  return schema.parse(JSON.parse(await readFile(path, 'utf8')));
}

export async function writePrivateFile({ path, content }: { path: string; content: string }): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: DIRECTORY_MODE });
  const temporaryPath = `${path}.tmp`;
  await writeFile(temporaryPath, content, { mode: FILE_MODE });
  await chmod(temporaryPath, FILE_MODE);
  await rename(temporaryPath, path);
}

export function jsonLinesOf({ items }: { items: unknown[] }): string {
  return items.map((item) => `${JSON.stringify(item)}${LINE_SEPARATOR}`).join('');
}

export function prettyJsonOf({ value }: { value: unknown }): string {
  return `${JSON.stringify(value, null, JSON_INDENT)}${LINE_SEPARATOR}`;
}
