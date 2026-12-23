import { CommandOutcomeKind, type CommandRunner } from '@akasha/media-preparer';
import { CommandFailure } from './command-failure';
import { OutputTextKey } from '@akasha/core';

const OPEN_SUCCESS_STATUS = 0;

export async function openBrowser({
  program,
  address,
  runner,
}: {
  program: string;
  address: string;
  runner: CommandRunner;
}): Promise<void> {
  const outcome = await runner({ program, args: [address], input: null }).catch((error: unknown) => {
    throw new CommandFailure({ key: OutputTextKey.BrowserOpenFailed, values: {}, cause: error });
  });
  if (outcome.kind !== CommandOutcomeKind.Completed) throw new CommandFailure({ key: OutputTextKey.BrowserOpenFailed, values: {} });
  if (outcome.status !== OPEN_SUCCESS_STATUS) throw new CommandFailure({ key: OutputTextKey.BrowserOpenFailed, values: {} });
}
