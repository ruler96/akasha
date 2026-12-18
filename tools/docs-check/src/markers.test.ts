import { describe, expect, it } from 'vitest';
import { GeneratedBlock } from './constants';
import { generatedBlocksIn, regenerate } from './markers';

const STALE_TEXT = ['Intro', '<!-- generated:media-job-statuses -->', 'stale', '<!-- /generated:media-job-statuses -->', 'Outro'].join(
  '\n',
);

describe('generated blocks', () => {
  it('lists the blocks a document holds, in order', () => {
    const text = `${STALE_TEXT}\n<!-- generated:export-record-kinds -->\nx\n<!-- /generated:export-record-kinds -->`;
    expect(generatedBlocksIn({ text })).toEqual([GeneratedBlock.MediaJobStatus, GeneratedBlock.ExportRecordKind]);
  });

  it('rewrites the content of a stale block and keeps the text around it', () => {
    const regenerated = regenerate({ text: STALE_TEXT });
    expect(regenerated.startsWith('Intro\n<!-- generated:media-job-statuses -->\n`pending`')).toBe(true);
    expect(regenerated.endsWith('`too_large`\n<!-- /generated:media-job-statuses -->\nOutro')).toBe(true);
  });

  it('is idempotent once a block is current', () => {
    const regenerated = regenerate({ text: STALE_TEXT });
    expect(regenerate({ text: regenerated })).toBe(regenerated);
  });

  it('regenerates a block whose body is empty', () => {
    const text = '<!-- generated:media-job-statuses -->\n<!-- /generated:media-job-statuses -->';
    expect(regenerate({ text })).toContain('`pending`');
  });

  it('refuses a block name that the generator does not know', () => {
    const text = '<!-- generated:unknown-block -->\nx\n<!-- /generated:unknown-block -->';
    expect(() => regenerate({ text })).toThrow('Unknown generated block: unknown-block');
  });
});
