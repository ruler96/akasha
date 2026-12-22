import { McpServer } from '@modelcontextprotocol/server';
import { SERVER_INSTRUCTIONS, TOOLS_SERVER_NAME, TOOLS_SERVER_VERSION } from './constants';
import type { RoleContext } from './context';
import type { AccountCapability } from './account-capability';
import { registerBoxTools } from './box-tools';
import { refuseLimitedOwner } from './limited-owner';
import { registerConnectionTools } from './connection-tools';
import { registerHandoffTools } from './handoff-tools';
import { registerHarnessTools } from './harness-tools';
import { registerOwnerBoxTools } from './owner-box-tools';
import { registerOwnerDataTools } from './owner-data-tools';
import { registerOwnerExportTools } from './owner-export-tools';
import { registerOwnerIntakeTools } from './owner-intake-tools';
import { registerOwnerImportTools } from './owner-import-tools';
import { registerOwnerMoveTools } from './owner-move-tools';
import { registerOwnerMediaTools } from './owner-media-tools';
import { registerOwnerVerificationTools } from './owner-verification-tools';
import { registerOwnerRestoreTools } from './owner-restore-tools';
import { registerOwnerRelationshipTools } from './owner-relationship-tools';
import { registerOwnerTools } from './owner-tools';
import { registerPrompts } from './prompts';
import { registerReadTools } from './read-tools';
import { registerRelationshipTools } from './relationship-tools';
import { registerResources } from './resources';
import { hintUnansweredConnection } from './setup-hint';
import { registerWriteTools } from './write-tools';

export function createToolsServer({
  context,
  account,
  isSetupNeeded,
}: {
  context: RoleContext;
  account: AccountCapability | null;
  isSetupNeeded: boolean;
}): McpServer {
  const server = new McpServer({ name: TOOLS_SERVER_NAME, version: TOOLS_SERVER_VERSION }, { instructions: SERVER_INSTRUCTIONS });
  registerConnectionTools({ server, context });
  if (isSetupNeeded) hintUnansweredConnection({ server });
  registerBoxTools({ server, context });
  registerReadTools({ server, context });
  registerHarnessTools({ server, context });
  registerPrompts({ server, context });
  registerResources({ server, context });
  registerRelationshipTools({ server, context });
  registerWriteTools({ server, context });
  registerHandoffTools({ server, context });
  if (account === null) return server;
  if (context.scope.allowedBoxes !== null) refuseLimitedOwner({ server });
  registerOwnerDataTools({ server, context });
  registerOwnerBoxTools({ server, context });
  registerOwnerExportTools({ server, context });
  registerOwnerIntakeTools({ server, context });
  registerOwnerImportTools({ server, context });
  registerOwnerMediaTools({ server, context });
  registerOwnerVerificationTools({ server, context });
  registerOwnerMoveTools({ server, context });
  registerOwnerRestoreTools({ server, context });
  registerOwnerRelationshipTools({ server, context });
  registerOwnerTools({ server, context, account });
  return server;
}
