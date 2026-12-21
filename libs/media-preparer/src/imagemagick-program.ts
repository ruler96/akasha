import { isMissingFile } from './file-errors';
import type { CommandRunner } from './command-runner';
import { MediaTool } from './media-tool';

const VERSION_ARGUMENTS = ['-version'];

async function isInstalledOf({ run, program }: { run: CommandRunner; program: MediaTool }): Promise<boolean> {
  return run({ program, args: VERSION_ARGUMENTS, input: null }).then(
    () => true,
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
  return (invocation) => run({ ...invocation, program: invocation.program === from ? to : invocation.program });
}
