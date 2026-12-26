import { type z } from 'zod';
import { type PromptResult } from './types/prompts.types';

export type PromptServer = {
  registerPrompt: <ArgsSchema extends z.ZodObject>(
    name: string,
    config: { title: string; description: string; argsSchema?: ArgsSchema },
    handler: (args: z.infer<ArgsSchema>) => PromptResult,
  ) => void;
};
