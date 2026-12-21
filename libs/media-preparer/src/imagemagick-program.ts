import { isMissingFile } from './file-errors';
import type { CommandRunner } from './command-runner';
import { MediaTool } from './media-tool';

const IDENTIFY_SUBCOMMAND = 'identify';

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

export async function imageMagickProgramOf({ run }: { run: CommandRunner }): Promise<MediaTool.Magick | MediaTool.Convert> {
  const isMagickInstalled = await isInstalledOf({ run, program: MediaTool.Magick });
  if (isMagickInstalled) return MediaTool.Magick;
  const isConvertInstalled = await isInstalledOf({ run, program: MediaTool.Convert });
  if (isConvertInstalled) return MediaTool.Convert;
  return MediaTool.Magick;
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
