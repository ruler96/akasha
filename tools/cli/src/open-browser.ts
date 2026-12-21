import { CommandOutcomeKind, type CommandRunner } from '@akasha/media-preparer';
import { OPEN_BROWSER_FAILED_MESSAGE } from './auth-constants';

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
    throw new Error(OPEN_BROWSER_FAILED_MESSAGE, { cause: error });
  });
  if (outcome.kind !== CommandOutcomeKind.Completed) throw new Error(OPEN_BROWSER_FAILED_MESSAGE);
  if (outcome.status !== OPEN_SUCCESS_STATUS) throw new Error(OPEN_BROWSER_FAILED_MESSAGE);
}
