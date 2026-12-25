import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { MediaType } from '@akasha/core';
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
import { flagValue, sha256Of } from './run-environment';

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
