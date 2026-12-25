import type { AccountCapabilityPort } from './types/capabilities.types';
import type { RoleContext } from './types/context.types';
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
import { registerOwnerEdgeClientTools } from './owner-edge-client-tools';
import { registerOwnerTools } from './owner-tools';
import { registerPrompts } from './prompts';
import type { PromptServer } from './types/prompts.types';
import { registerReadTools } from './read-tools';
import { registerRelationshipTools } from './relationship-tools';
import { registerResources } from './resources';
import type { ResourceServer } from './types/resources.types';
import { registerWriteTools } from './write-tools';
import { hintingToolServerOf, refusingToolServerOf } from './tool-registrar';
import type { ToolServer } from './types/tool-registrar.types';
import type { ToolsServerPorts } from './types/tools-server.types';

export function registerToolsOf({
  ports,
  context,
  account,
  isSetupNeeded,
}: {
  ports: ToolsServerPorts;
  context: RoleContext;
  account: AccountCapabilityPort | null;
  isSetupNeeded: boolean;
}): void {
  registerConnectionTools({ server: ports.tools, context });
  const tools = isSetupNeeded ? hintingToolServerOf({ toolServer: ports.tools }) : ports.tools;
  registerBoxTools({ server: tools, context });
  registerReadTools({ server: tools, context });
  registerHarnessTools({ server: tools, context });
  registerPrompts({ server: ports.prompts, context });
  registerResources({ server: ports.resources, context });
  registerRelationshipTools({ server: tools, context });
  registerWriteTools({ server: tools, context });
  registerHandoffTools({ server: tools, context });
  if (account === null) return;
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
  registerOwnerEdgeClientTools({ server: ownerTools, context });
  registerOwnerTools({ server: ownerTools, context, account });
}
