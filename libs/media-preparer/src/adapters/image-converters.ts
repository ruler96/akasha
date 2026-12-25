import { scopedRunOf } from './command-runner';
import { type CommandRunner } from '@akasha/core';
import { PIXEL_WIDTH_PATTERN } from '../constants';
import { invoke, MediaTool, MediaToolFailedError } from './media-tool';

export interface ImageConverter {
  toJpeg(input: { inputPath: string; outputPath: string; maxWidth: number; quality: number; signal?: AbortSignal }): Promise<void>;
}

async function pixelWidthOf({ run, inputPath }: { run: CommandRunner; inputPath: string }): Promise<number> {
  const probe = await invoke({ run, tool: MediaTool.Sips, label: inputPath, args: ['-g', 'pixelWidth', inputPath] });
  const match = PIXEL_WIDTH_PATTERN.exec(probe.output);
  if (match?.[1] === undefined) throw new MediaToolFailedError({ tool: MediaTool.Sips, label: inputPath, reason: 'no pixel width' });
  return Number(match[1]);
}

export function sipsImageConverter({ run }: { run: CommandRunner }): ImageConverter {
  return {
    async toJpeg({ inputPath, outputPath, maxWidth, quality, signal }) {
      const scoped = scopedRunOf({ run, signal });
      const isTooWide = (await pixelWidthOf({ run: scoped, inputPath })) > maxWidth;
      const resample = isTooWide ? ['--resampleWidth', String(maxWidth)] : [];
      await invoke({
        run: scoped,
        tool: MediaTool.Sips,
        label: inputPath,
        args: ['-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality), ...resample, inputPath, '--out', outputPath],
      });
    },
  };
}

export function magickImageConverter({ run }: { run: CommandRunner }): ImageConverter {
  return {
    async toJpeg({ inputPath, outputPath, maxWidth, quality, signal }) {
      await invoke({
        run: scopedRunOf({ run, signal }),
        tool: MediaTool.Magick,
        label: inputPath,
        args: [
          `${inputPath}[0]`,
          '-auto-orient',
          '-resize',
          `${maxWidth}x>`,
          '-background',
          'white',
          '-flatten',
          '-quality',
          String(quality),
          outputPath,
        ],
      });
    },
  };
}
