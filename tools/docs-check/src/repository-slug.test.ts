import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OLD_REPOSITORY_SLUG, OLD_REPOSITORY_SLUG_DEFINITION_FILE, OLD_REPOSITORY_SLUG_HISTORY_MARKER, REPOSITORY_ROOT } from './constants';

const trackedFiles = execFileSync('git', ['ls-files'], { cwd: REPOSITORY_ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((file) => file !== OLD_REPOSITORY_SLUG_DEFINITION_FILE)
  .filter((file) => statSync(join(REPOSITORY_ROOT, file)).isFile());

describe('repository slug', () => {
  it('names the repository by its current slug, except on a line that marks the history', () => {
    const offendingLines = trackedFiles.flatMap((file) =>
      readFileSync(join(REPOSITORY_ROOT, file), 'utf8')
        .split('\n')
        .filter((line) => line.includes(OLD_REPOSITORY_SLUG) && !line.includes(OLD_REPOSITORY_SLUG_HISTORY_MARKER))
        .map(() => file),
    );
    expect(offendingLines).toEqual([]);
  });
});
