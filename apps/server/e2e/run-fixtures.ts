import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { MediaType } from '@akasha/core';
import { createReadStream } from 'node:fs';
import { open, readFile, stat } from 'node:fs/promises';
import {
  FIXTURE_FILES,
  type Fixture,
  MANIFEST_FILE_NAME,
  type ManifestEntry,
  ONLY_FLAG,
  TOTALITY_FLAG,
  TOTALITY_MANIFEST_FILE_NAME,
  type TotalityEntry,
} from './run-constants';

export function flagValue({ flag }: { flag: string }): string {
  const index = process.argv.indexOf(flag);
  const value = process.argv[index + 1];
  if (index === -1 || value === undefined) throw new Error(`${flag} needs a value`);
  return value;
}

export function sha256Of({ path }: { path: string }): Promise<string> {
  return new Promise((done, fail) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', fail)
      .on('end', () => done(hash.digest('hex')));
  });
}

export async function readPart({ path, from, length }: { path: string; from: number; length: number }): Promise<Buffer> {
  const handle = await open(path, 'r');
  const buffer = Buffer.alloc(length);
  await handle.read(buffer, 0, length, from);
  await handle.close();
  return buffer;
}

async function loadTotalityFixtures({ directory }: { directory: string }): Promise<Fixture[]> {
  const entries = JSON.parse(await readFile(join(directory, TOTALITY_MANIFEST_FILE_NAME), 'utf8')) as TotalityEntry[];
  return Promise.all(
    entries.map(async (entry) => {
      if (entry.file === null) return { ...entry, size: 0, sha256: null };
      const { size } = await stat(join(directory, entry.file));
      return { ...entry, size, sha256: await sha256Of({ path: join(directory, entry.file) }) };
    }),
  );
}

export async function loadFixtures({ directory }: { directory: string }): Promise<Fixture[]> {
  if (process.argv.includes(TOTALITY_FLAG)) return loadTotalityFixtures({ directory });
  const manifest = JSON.parse(await readFile(join(directory, MANIFEST_FILE_NAME), 'utf8')) as ManifestEntry[];
  const selected = process.argv.includes(ONLY_FLAG) ? flagValue({ flag: ONLY_FLAG }).split(',') : FIXTURE_FILES;
  const entries = selected.map((file) => {
    const entry = manifest.find((candidate) => candidate.file === file);
    if (entry === undefined) throw new Error(`${file} is not in the manifest`);
    return entry;
  });
  return Promise.all(
    entries.map(async (entry) => {
      const { size } = await stat(join(directory, entry.file));
      return {
        sourceType: MediaType.Note,
        file: entry.file,
        mime: entry.mime,
        size,
        sha256: await sha256Of({ path: join(directory, entry.file) }),
      };
    }),
  );
}
