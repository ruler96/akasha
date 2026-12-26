import { type PromptServer } from './prompts.types';
import { type ResourceServer } from './resources.types';
import { type ToolServer } from './tool-registrar.types';

export type ToolsServerPorts = { tools: ToolServer; prompts: PromptServer; resources: ResourceServer };
