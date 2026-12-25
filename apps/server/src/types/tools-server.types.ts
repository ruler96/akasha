import type { ToolServer } from './tool-registrar.types';
import type { PromptServer } from './prompts.types';
import type { ResourceServer } from './resources.types';

export type ToolsServerPorts = { tools: ToolServer; prompts: PromptServer; resources: ResourceServer };
