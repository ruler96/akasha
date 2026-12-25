import { AgentRole } from '@akasha/core';
import { z } from 'zod';
import { type RoleContext } from './types/context.types';
import { TEXT_RESPONSE_TYPE } from './constants';
import { PROMPT_TOPIC_MAX_LENGTH, PROMPT_USER_ROLE } from './harness-constants';
import { PromptName } from './harness-enums';
import { recallPromptOf, rememberThisPromptOf, weeklyReviewPromptOf } from './prompts/memory-workflow.prompt';
import type { PromptResult, PromptServer, PromptsContext } from './types/prompts.types';

function userMessage({ text }: { text: string }): PromptResult {
  return { messages: [{ role: PROMPT_USER_ROLE, content: { type: TEXT_RESPONSE_TYPE, text } }] };
}

export function registerPrompts({ server, context }: { server: PromptServer; context: PromptsContext }): void {
  const isOwner = context.scope.role === AgentRole.Owner;

  server.registerPrompt(
    PromptName.Recall,
    {
      title: 'Recall',
      description: 'Search akasha and summarize what it knows about a topic.',
      argsSchema: z.object({ topic: z.string().min(1).max(PROMPT_TOPIC_MAX_LENGTH) }),
    },
    ({ topic }) => userMessage({ text: recallPromptOf({ topic }) }),
  );

  server.registerPrompt(
    PromptName.RememberThis,
    { title: 'Remember this', description: 'Turn the current conversation into memories with boxes and relationships.' },
    () => userMessage({ text: rememberThisPromptOf() }),
  );

  server.registerPrompt(
    PromptName.WeeklyReview,
    { title: 'Weekly review', description: 'Work the enrichment queue and the proposals waiting for the owner.' },
    () => userMessage({ text: weeklyReviewPromptOf({ isOwner }) }),
  );
}
