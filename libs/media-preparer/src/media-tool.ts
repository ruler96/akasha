import { isMissingFile } from './file-errors';
import { CommandOutcomeKind, stoppedReasonOf } from './command-runner';
import type { CommandResult, CommandRunner } from './command-runner';
import {
  IMAGEMAGICK_IDENTIFY_SUBCOMMAND,
  IMAGEMAGICK_VERSION_FLAG,
  MEDIA_TOOL_DIAGNOSTIC_LINE_COUNT,
  MEDIA_TOOL_DIAGNOSTIC_MAX_CHARACTERS,
  SUCCESS_STATUS,
} from './constants';

export enum MediaTool {
  Ffmpeg = 'ffmpeg',
  Ffprobe = 'ffprobe',
  Pdfinfo = 'pdfinfo',
  Pdftoppm = 'pdftoppm',
  Pdftotext = 'pdftotext',
  Sips = 'sips',
  Magick = 'magick',
  Convert = 'convert',
  Identify = 'identify',
}

const FFMPEG_HINT =
  'install ffmpeg with `brew install ffmpeg` on macOS, `apt-get install ffmpeg` on Debian or Ubuntu, or `apk add ffmpeg` on Alpine';
const POPPLER_HINT =
  'install poppler with `brew install poppler` on macOS, `apt-get install poppler-utils` on Debian or Ubuntu, or `apk add poppler-utils` on Alpine';
const IMAGEMAGICK_HINT =
  'install imagemagick with `brew install imagemagick` on macOS, `apt-get install imagemagick` on Debian or Ubuntu, or `apk add imagemagick` on Alpine';

const INSTALL_HINTS: Record<MediaTool, string> = {
  [MediaTool.Ffmpeg]: FFMPEG_HINT,
  [MediaTool.Ffprobe]: `it ships with ffmpeg; ${FFMPEG_HINT}`,
  [MediaTool.Pdfinfo]: POPPLER_HINT,
  [MediaTool.Pdftoppm]: POPPLER_HINT,
  [MediaTool.Pdftotext]: POPPLER_HINT,
  [MediaTool.Sips]: 'it ships with macOS; run the import on a Mac',
  [MediaTool.Magick]: IMAGEMAGICK_HINT,
  [MediaTool.Convert]: IMAGEMAGICK_HINT,
  [MediaTool.Identify]: IMAGEMAGICK_HINT,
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

const BRACKETED_PREFIX_PATTERN = /\[[^\]]*\]\s*/g;

const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f]/g;

function sanitizedLineOf({ line }: { line: string }): string {
  const withoutPrefix = line.replace(BRACKETED_PREFIX_PATTERN, '').replace(CONTROL_CHARACTER_PATTERN, '');
  return withoutPrefix
    .split(' ')
    .filter((token) => !token.includes('/') && !token.includes('\\'))
    .join(' ')
    .trim();
}

function diagnosticOf({ errorOutput, paths }: { errorOutput: string; paths: string[] }): string {
  const lines = errorOutput
    .split('\n')
    .map((line) => sanitizedLineOf({ line: paths.reduce((text, path) => text.split(`${path}:`).join('').split(path).join(''), line) }))
    .filter((line) => line !== '');
  return lines.slice(-MEDIA_TOOL_DIAGNOSTIC_LINE_COUNT).join('; ').slice(0, MEDIA_TOOL_DIAGNOSTIC_MAX_CHARACTERS);
}

function failureReasonOf({ status, errorOutput, paths }: { status: number; errorOutput: string; paths: string[] }): string {
  const exitReason = `exited with status ${status}`;
  const diagnostic = diagnosticOf({ errorOutput, paths });
  if (diagnostic === '') return exitReason;
  return `${exitReason}: ${diagnostic}`;
}

export async function invoke({
  run,
  tool,
  args,
  label,
  overflowReason,
}: {
  run: CommandRunner;
  tool: MediaTool;
  args: string[];
  label: string;
  overflowReason?: string;
}): Promise<CommandResult> {
  const result = await run({ program: tool, args, input: null }).catch((error: unknown) => {
    if (isMissingFile({ error })) throw new MissingToolError({ tool });
    throw error;
  });
  if (result.kind === CommandOutcomeKind.OutputTooLarge && overflowReason !== undefined) {
    throw new MediaToolFailedError({ tool, label, reason: overflowReason });
  }
  if (result.kind !== CommandOutcomeKind.Completed) {
    throw new MediaToolFailedError({ tool, label, reason: stoppedReasonOf({ outcome: result }) });
  }
  if (result.status !== SUCCESS_STATUS) {
    throw new MediaToolFailedError({
      tool,
      label,
      reason: failureReasonOf({ status: result.status, errorOutput: result.errorOutput, paths: args.filter((arg) => arg.includes('/')) }),
    });
  }
  return result;
}

const imageMagickProgramByRunner = new WeakMap<CommandRunner, Promise<MediaTool>>();

async function isInstalledOf({ run, tool }: { run: CommandRunner; tool: MediaTool }): Promise<boolean> {
  return run({ program: tool, args: [IMAGEMAGICK_VERSION_FLAG], input: null }).then(
    () => true,
    (error: unknown) => {
      if (isMissingFile({ error })) return false;
      throw error;
    },
  );
}

async function detectImageMagickOf({ run }: { run: CommandRunner }): Promise<MediaTool> {
  if (await isInstalledOf({ run, tool: MediaTool.Magick })) return MediaTool.Magick;
  if (await isInstalledOf({ run, tool: MediaTool.Convert })) return MediaTool.Convert;
  return MediaTool.Magick;
}

function imageMagickProgramOf({ run }: { run: CommandRunner }): Promise<MediaTool> {
  const detected = imageMagickProgramByRunner.get(run);
  if (detected !== undefined) return detected;
  const detecting = detectImageMagickOf({ run });
  imageMagickProgramByRunner.set(run, detecting);
  return detecting;
}

export async function invokeImageMagick({
  run,
  label,
  args,
  overflowReason,
}: {
  run: CommandRunner;
  label: string;
  args: string[];
  overflowReason?: string;
}): Promise<CommandResult> {
  const program = await imageMagickProgramOf({ run });
  if (program === MediaTool.Magick) return invoke({ run, tool: MediaTool.Magick, args, label, overflowReason });
  if (args[0] === IMAGEMAGICK_IDENTIFY_SUBCOMMAND) {
    return invoke({ run, tool: MediaTool.Identify, args: args.slice(1), label, overflowReason });
  }
  return invoke({ run, tool: MediaTool.Convert, args, label, overflowReason });
}
