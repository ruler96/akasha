import { chmod, writeFile } from 'node:fs/promises';
import { AgentRole } from '@akasha/core';
import { enrollPasskey, openBrowser } from './browser';
import { TOKEN_FILE_MODE } from './constants';
import { connect } from './oauth';

export async function createTestOwner({ inviteAddress, tokenFile }: { inviteAddress: string; tokenFile: string }): Promise<void> {
  const signedIn = await openBrowser();
  try {
    await enrollPasskey({ page: signedIn.page, inviteAddress });
    const connection = await connect({ page: signedIn.page, role: AgentRole.Owner });
    await writeFile(tokenFile, connection.accessToken, { mode: TOKEN_FILE_MODE });
    await chmod(tokenFile, TOKEN_FILE_MODE);
  } finally {
    await signedIn.browser.close();
  }
}
