import { isMissingFile } from './file-errors';
import type { CommandResult, CommandRunner } from './command-runner';
import { SUCCESS_STATUS } from './constants';

export enum MediaTool {
  Ffmpeg = 'ffmpeg',
  Ffprobe = 'ffprobe',
  Pdftotext = 'pdftotext',
  Pdftoppm = 'pdftoppm',
  Sips = 'sips',
  Magick = 'magick',
}

const INSTALL_HINTS: Record<MediaTool, string> = {
  [MediaTool.Ffmpeg]: 'install it with `brew install ffmpeg`',
  [MediaTool.Ffprobe]: 'it ships with ffmpeg; install it with `brew install ffmpeg`',
  [MediaTool.Pdftotext]: 'install it with `brew install poppler`',
  [MediaTool.Pdftoppm]: 'install it with `brew install poppler`',
  [MediaTool.Sips]: 'it ships with macOS; run the import on a Mac',
  [MediaTool.Magick]: 'install it with `brew install imagemagick`',
};

export class MissingToolError extends Error {
  constructor({ tool }: { tool: MediaTool }) {
    super(`${tool} is not installed: ${INSTALL_HINTS[tool]}, then run the same import command again`);
  }
}

export class MediaToolFailedError extends Error {
  readonly tool: string;
  readonly reason: string;

  constructor({ tool, label, reason }: { tool: string; label: string; reason: string }) {
    super(`${tool} failed on media ${label}: ${reason}`);
    this.tool = tool;
    this.reason = reason;
  }
}

export async function invoke({
  run,
  tool,
  args,
  label,
}: {
  run: CommandRunner;
  tool: MediaTool;
  args: string[];
  label: string;
}): Promise<CommandResult> {
  const result = await run({ program: tool, args, input: null }).catch((error: unknown) => {
    if (isMissingFile({ error })) throw new MissingToolError({ tool });
    throw error;
  });
  if (result.status !== SUCCESS_STATUS) {
    throw new MediaToolFailedError({ tool, label, reason: `exited with status ${result.status}` });
  }
  return result;
}
