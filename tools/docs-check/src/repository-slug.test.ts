import { execFileSync } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { FileEntryKind, SymlinkPolicy } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { OLD_REPOSITORY_SLUG, OLD_REPOSITORY_SLUG_DEFINITION_FILE, OLD_REPOSITORY_SLUG_HISTORY_MARKER, REPOSITORY_ROOT } from './constants';

const fileSystem = nodeFileSystemOf();

async function isFileAt({ path }: { path: string }): Promise<boolean> {
  const resolvedPath = await fileSystem.realPathOf({ path });
  const entries = await fileSystem.entriesOf({ path: dirname(resolvedPath) });
  return entries.some((entry) => entry.name === basename(resolvedPath) && entry.kind === FileEntryKind.File);
}

const candidateFiles = execFileSync('git', ['ls-files'], { cwd: REPOSITORY_ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((file) => file !== OLD_REPOSITORY_SLUG_DEFINITION_FILE);

const trackedFiles = (
  await Promise.all(candidateFiles.map(async (file) => ((await isFileAt({ path: join(REPOSITORY_ROOT, file) })) ? [file] : [])))
).flat();

describe('repository slug', () => {
  it('names the repository by its current slug, except on a line that marks the history', async () => {
    const offendingLinesPerFile = await Promise.all(
      trackedFiles.map(async (file) =>
        (await fileSystem.readText({ path: join(REPOSITORY_ROOT, file), symlinkPolicy: SymlinkPolicy.Follow }))
          .split('\n')
          .filter((line) => line.includes(OLD_REPOSITORY_SLUG) && !line.includes(OLD_REPOSITORY_SLUG_HISTORY_MARKER))
          .map(() => file),
      ),
    );
    expect(offendingLinesPerFile.flat()).toEqual([]);
  });
});
