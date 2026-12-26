import { type z } from 'zod';
import { type ToolConfig, type ToolHandler } from './types/tool-registrar.types';

export type ToolServer = {
  registerTool: <InputArgs extends z.ZodObject>(name: string, config: ToolConfig<InputArgs>, handler: ToolHandler<InputArgs>) => void;
};
