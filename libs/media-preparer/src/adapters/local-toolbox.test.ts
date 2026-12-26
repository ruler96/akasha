import { MEDIA_PDF_TEXT_CEILING_BYTES } from '@akasha/core';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PDF_FIRST_PAGE } from '../constants';
import { type CommandRunner } from '@akasha/core';
import { mediaPreparerOf } from '../media-preparation';
import { localToolboxOf } from './local-toolbox';
import type { PreparationInput } from '../types/media-preparer.types';

const HEIC_MIME = 'image/heic';
const HEIC_SIZE = 12;
const HEIC_HEADER_HEX = '000000186674797068656963';

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'akasha-local-preparer-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

async function heicInputOf(): Promise<PreparationInput> {
  const inputPath = join(workspace, 'photo.heic');
  await writeFile(inputPath, Buffer.from(HEIC_HEADER_HEX, 'hex'));
  return {
    inputPath,
    mime: HEIC_MIME,
    size: HEIC_SIZE,
    label: 'photo.heic',
    directory: workspace,
    extractText: false,
    fromPage: PDF_FIRST_PAGE,
  };
}

function missingRunnerRecording({ programs }: { programs: string[] }): CommandRunner {
  return async ({ program }) => {
    programs.push(program);
    throw Object.assign(new Error(`spawn ${program} ENOENT`), { code: 'ENOENT' });
  };
}

describe('the local toolbox', () => {
  it('converts heic with sips on macOS', async () => {
    const programs: string[] = [];
    const toolboxOf = await localToolboxOf({ run: missingRunnerRecording({ programs }), prefersSips: true });
    const preparer = mediaPreparerOf({ toolboxOf, textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES });
    await expect(preparer(await heicInputOf())).rejects.toThrow('sips is not installed');
    expect(programs).toContain('sips');
  });

  it('converts heic with ImageMagick off macOS, where sips does not exist', async () => {
    const programs: string[] = [];
    const toolboxOf = await localToolboxOf({ run: missingRunnerRecording({ programs }), prefersSips: false });
    const preparer = mediaPreparerOf({ toolboxOf, textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES });
    await expect(preparer(await heicInputOf())).rejects.toThrow('magick is not installed');
    expect(programs).toEqual(['magick', 'convert', 'magick']);
  });
});
