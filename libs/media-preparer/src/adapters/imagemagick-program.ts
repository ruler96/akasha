import { isMissingFile } from './file-errors';
import { CommandOutcomeKind, type CommandRunner } from '@akasha/core';
import { MediaTool } from '../media-tool-names';

const IDENTIFY_SUBCOMMAND = 'identify';

const VERSION_ARGUMENTS = ['-version'];
const SUCCESS_STATUS = 0;

async function isInstalledOf({ run, program }: { run: CommandRunner; program: MediaTool }): Promise<boolean> {
  return run({ program, args: VERSION_ARGUMENTS, input: null }).then(
    (outcome) => outcome.kind === CommandOutcomeKind.Completed && outcome.status === SUCCESS_STATUS,
    (error: unknown) => {
      if (isMissingFile({ error })) return false;
      throw error;
    },
  );
}

const programByRunner = new WeakMap<CommandRunner, Promise<MediaTool.Magick | MediaTool.Convert>>();

async function detectImageMagickOf({ run }: { run: CommandRunner }): Promise<MediaTool.Magick | MediaTool.Convert> {
  const isMagickInstalled = await isInstalledOf({ run, program: MediaTool.Magick });
  if (isMagickInstalled) return MediaTool.Magick;
  const isConvertInstalled = await isInstalledOf({ run, program: MediaTool.Convert });
  if (isConvertInstalled) return MediaTool.Convert;
  return MediaTool.Magick;
}

export function imageMagickProgramOf({ run }: { run: CommandRunner }): Promise<MediaTool.Magick | MediaTool.Convert> {
  const detected = programByRunner.get(run);
  if (detected !== undefined) return detected;
  const detecting = detectImageMagickOf({ run });
  programByRunner.set(run, detecting);
  return detecting;
}

export function programAliasRunnerOf({ run, from, to }: { run: CommandRunner; from: MediaTool; to: MediaTool }): CommandRunner {
  return (invocation) => {
    if (invocation.program !== from) return run(invocation);
    if (to === MediaTool.Convert && invocation.args[0] === IDENTIFY_SUBCOMMAND) {
      return run({ ...invocation, program: MediaTool.Identify, args: invocation.args.slice(1) });
    }
    return run({ ...invocation, program: to });
  };
}
