import { z } from 'zod';
import { type RoleContext } from './context.types';
import { TEXT_RESPONSE_TYPE } from '../constants';
import { PROMPT_USER_ROLE } from '../harness-constants';

export type PromptResult = { messages: { role: typeof PROMPT_USER_ROLE; content: { type: typeof TEXT_RESPONSE_TYPE; text: string } }[] };

export type PromptServer = {
  registerPrompt: <ArgsSchema extends z.ZodObject>(
    name: string,
    config: { title: string; description: string; argsSchema?: ArgsSchema },
    handler: (args: z.infer<ArgsSchema>) => PromptResult,
  ) => void;
};

export type PromptsContext = Pick<RoleContext, 'scope'>;
