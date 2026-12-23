import { McpServer } from '@modelcontextprotocol/server';
import { SERVER_INSTRUCTIONS, TOOLS_SERVER_NAME, TOOLS_SERVER_VERSION } from './constants';
import type { RoleContext } from './context';
import type { AccountCapability } from './adapters/account-capability';
import { registerBoxTools } from './box-tools';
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
import { registerWriteTools } from './write-tools';
import { hintingToolServerOf, refusingToolServerOf, type ToolServerOf } from './tool-registrar';

export function createToolsServer({
  context,
  account,
  isSetupNeeded,
  toolServerOf,
}: {
  context: RoleContext;
  account: AccountCapability | null;
  isSetupNeeded: boolean;
  toolServerOf: ToolServerOf;
}): McpServer {
  const server = new McpServer({ name: TOOLS_SERVER_NAME, version: TOOLS_SERVER_VERSION }, { instructions: SERVER_INSTRUCTIONS });
  const plainTools = toolServerOf({ server });
  registerConnectionTools({ server: plainTools, context });
  const tools = isSetupNeeded ? hintingToolServerOf({ toolServer: plainTools }) : plainTools;
  registerBoxTools({ server: tools, context });
  registerReadTools({ server: tools, context });
  registerHarnessTools({ server: tools, context });
  registerPrompts({ server, context });
  registerResources({ server, context });
  registerRelationshipTools({ server: tools, context });
  registerWriteTools({ server: tools, context });
  registerHandoffTools({ server: tools, context });
  if (account === null) return server;
  const ownerTools = context.scope.allowedBoxes === null ? tools : refusingToolServerOf({ toolServer: tools });
  registerOwnerDataTools({ server: ownerTools, context });
  registerOwnerBoxTools({ server: ownerTools, context });
  registerOwnerExportTools({ server: ownerTools, context });
  registerOwnerIntakeTools({ server: ownerTools, context });
  registerOwnerImportTools({ server: ownerTools, context });
  registerOwnerMediaTools({ server: ownerTools, context });
  registerOwnerVerificationTools({ server: ownerTools, context });
  registerOwnerMoveTools({ server: ownerTools, context });
  registerOwnerRestoreTools({ server: ownerTools, context });
  registerOwnerRelationshipTools({ server: ownerTools, context });
  registerOwnerTools({ server: ownerTools, context, account });
  return server;
}
