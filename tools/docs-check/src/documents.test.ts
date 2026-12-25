import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { describe, expect, it } from 'vitest';
import { REPOSITORY_ROOT } from './constants';
import { brokenLinksOf, flagsOf, headingSlugOf, headingSlugsOf, sectionOf } from './documents';

const fileSystem = nodeFileSystemOf();

describe('documents', () => {
  it('reports a link whose file is missing and ignores links inside code fences and external targets', async () => {
    const text = [
      '[ok](docs/architecture.md)',
      '[gone](docs/missing.md)',
      '[web](https://example.com)',
      '## Top',
      '[anchor](#top)',
      '[missing anchor](#nowhere)',
      '```',
      '[code](docs/missing.md)',
      '```',
    ].join('\n');
    expect(await brokenLinksOf({ fileSystem, file: `${REPOSITORY_ROOT}/README.md`, text })).toEqual(['docs/missing.md', '#nowhere']);
  });

  it('reports an anchor that no heading of the target file produces', async () => {
    const text = '[ok](docs/architecture.md#configuration)\n[gone](docs/architecture.md#no-such-section)';
    expect(await brokenLinksOf({ fileSystem, file: `${REPOSITORY_ROOT}/README.md`, text })).toEqual([
      'docs/architecture.md#no-such-section',
    ]);
  });

  it('slugs headings the way the forge does', () => {
    expect(headingSlugOf({ heading: 'Run the server locally' })).toBe('run-the-server-locally');
    expect(headingSlugOf({ heading: 'Limits (per request)' })).toBe('limits-per-request');
    expect(headingSlugsOf({ text: '# Top\n## Two words\n' })).toEqual(['top', 'two-words']);
  });

  it('skips placeholder targets of the decision record template', async () => {
    const text = '[NNNN](NNNN-slug.md)';
    expect(await brokenLinksOf({ fileSystem, file: `${REPOSITORY_ROOT}/docs/adr/README.md`, text })).toEqual([]);
  });

  it('returns the lines of one section up to the next heading', () => {
    const text = ['## Configuration', 'a', '| b |', '## Limits', 'c'].join('\n');
    expect(sectionOf({ text, heading: '## Configuration' })).toEqual(['## Configuration', 'a', '| b |'].join('\n'));
  });

  it('refuses a section heading that is not in the document', () => {
    expect(() => sectionOf({ text: '## Limits', heading: '## Configuration' })).toThrow('Missing section: ## Configuration');
  });

  it('lists each command line flag once', () => {
    expect(flagsOf({ text: 'akasha move --to <box> [--dry-run] --to' })).toEqual(['--to', '--dry-run']);
  });
});
