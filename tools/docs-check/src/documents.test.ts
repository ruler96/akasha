import { describe, expect, it } from 'vitest';
import { REPOSITORY_ROOT } from './constants';
import { brokenLinksOf, flagsOf, sectionOf } from './documents';

describe('documents', () => {
  it('reports a link whose file is missing and ignores links inside code fences and external targets', () => {
    const text = [
      '[ok](docs/architecture.md)',
      '[gone](docs/missing.md)',
      '[web](https://example.com)',
      '[anchor](#top)',
      '```',
      '[code](docs/missing.md)',
      '```',
    ].join('\n');
    expect(brokenLinksOf({ file: `${REPOSITORY_ROOT}/README.md`, text })).toEqual(['docs/missing.md']);
  });

  it('skips placeholder targets of the decision record template', () => {
    const text = '[NNNN](NNNN-slug.md)';
    expect(brokenLinksOf({ file: `${REPOSITORY_ROOT}/docs/adr/README.md`, text })).toEqual([]);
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
