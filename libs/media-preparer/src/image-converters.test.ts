import { describe, expect, it } from 'vitest';
import { CommandOutcomeKind, type CommandRunner } from './command-runner';
import { magickImageConverter } from './image-converters';

describe('magickImageConverter', () => {
  it('runs magick under the signal of the preparation, so a delete stops the conversion', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const run: CommandRunner = async ({ signal }) => {
      signals.push(signal);
      return { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' };
    };
    const controller = new AbortController();
    await magickImageConverter({ run }).toJpeg({
      inputPath: '/in.png',
      outputPath: '/out.jpg',
      maxWidth: 1,
      quality: 1,
      signal: controller.signal,
    });
    expect(signals.every((signal) => signal === controller.signal)).toBe(true);
  });
});
