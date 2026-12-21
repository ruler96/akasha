import type { CommandRunner } from '@akasha/media-preparer';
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
  const result = await runner({ program, args: [address], input: null }).catch((error: unknown) => {
    throw new Error(OPEN_BROWSER_FAILED_MESSAGE, { cause: error });
  });
  if (result.status !== OPEN_SUCCESS_STATUS) throw new Error(OPEN_BROWSER_FAILED_MESSAGE);
}
