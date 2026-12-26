import { type PromptServer } from '../prompt-server-port';
import { type ResourceServer } from '../resource-server-port';
import { type ToolServer } from '../tool-server-port';

export type ToolsServerPorts = { tools: ToolServer; prompts: PromptServer; resources: ResourceServer };
