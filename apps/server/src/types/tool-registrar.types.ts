import { type z } from 'zod';
import { type ToolResult } from './envelope.types';

type ToolAnnotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
};

export type ToolConfig<InputArgs extends z.ZodObject> = {
  title?: string;
  description?: string;
  inputSchema: InputArgs;
  annotations?: ToolAnnotations;
};

export type ToolHandler<InputArgs extends z.ZodObject> = (args: z.infer<InputArgs>) => ToolResult | Promise<ToolResult>;

export type ToolServer = {
  registerTool: <InputArgs extends z.ZodObject>(name: string, config: ToolConfig<InputArgs>, handler: ToolHandler<InputArgs>) => void;
};
