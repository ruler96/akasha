import { AgentRole } from '@akasha/core';
import { z } from 'zod';
import { type RoleContext } from './types/context.types';
import { TEXT_RESPONSE_TYPE } from './constants';
import { PROMPT_TOPIC_MAX_LENGTH, PROMPT_USER_ROLE } from './harness-constants';
import { PromptName } from './harness-enums';
import { recallPromptOf, rememberThisPromptOf, weeklyReviewPromptOf } from './prompts/memory-workflow.prompt';
import type { PromptResult, PromptsContext } from './types/prompts.types';
import type { PromptServer } from './prompt-server-port';
import {
  RECALL_PROMPT_DESCRIPTION,
  REMEMBER_THIS_PROMPT_DESCRIPTION,
  WEEKLY_REVIEW_PROMPT_DESCRIPTION,
} from './prompts/prompt-descriptions.prompt';

function userMessage({ text }: { text: string }): PromptResult {
  return { messages: [{ role: PROMPT_USER_ROLE, content: { type: TEXT_RESPONSE_TYPE, text } }] };
}

export function registerPrompts({ server, context }: { server: PromptServer; context: PromptsContext }): void {
  const isOwner = context.scope.role === AgentRole.Owner;

  server.registerPrompt(
    PromptName.Recall,
    {
      title: 'Recall',
      description: RECALL_PROMPT_DESCRIPTION,
      argsSchema: z.object({ topic: z.string().min(1).max(PROMPT_TOPIC_MAX_LENGTH) }),
    },
    ({ topic }) => userMessage({ text: recallPromptOf({ topic }) }),
  );

  server.registerPrompt(PromptName.RememberThis, { title: 'Remember this', description: REMEMBER_THIS_PROMPT_DESCRIPTION }, () =>
    userMessage({ text: rememberThisPromptOf() }),
  );

  server.registerPrompt(PromptName.WeeklyReview, { title: 'Weekly review', description: WEEKLY_REVIEW_PROMPT_DESCRIPTION }, () =>
    userMessage({ text: weeklyReviewPromptOf({ isOwner }) }),
  );
}
