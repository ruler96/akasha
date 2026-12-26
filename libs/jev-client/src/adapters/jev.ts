import { z } from 'zod';
import { JEV_DOMAIN_QUESTION_PREFIX, JEV_MODEL } from './constants';
import { Domain, Sensitivity, type VerificationDecision, type VerificationQuestionTexts } from '@akasha/core';
import { JevQuestion } from './jev-questions';
import { JevQuestionType } from './constants';
import type { NoulQuestion, JevBody } from './types/jev.types';
import type { VerifierPolicy } from '../types/verifier-policy.types';

const noulSchema = z.object({ type: z.literal(JevQuestionType.Noul), noul: z.number().min(0).max(1) });

const choiceSchema = z.object({
  type: z.literal(JevQuestionType.Choice),
  choice: z.enum(Sensitivity),
  probabilities: z.record(z.enum(Sensitivity), z.number().min(0).max(1)),
});

export function domainQuestionId({ domain }: { domain: Domain }): string {
  return `${JEV_DOMAIN_QUESTION_PREFIX}${domain}`;
}

export function buildJevBody({ text, questionTexts }: { text: string; questionTexts: VerificationQuestionTexts }): JevBody {
  const domainQuestions = Object.values(Domain).map((domain): [string, NoulQuestion] => [
    domainQuestionId({ domain }),
    { type: JevQuestionType.Noul, instructions: questionTexts.domains[domain] },
  ]);
  return {
    model: JEV_MODEL,
    state: text,
    questions: {
      ...Object.fromEntries(domainQuestions),
      [JevQuestion.Sensitivity]: {
        type: JevQuestionType.Choice,
        instructions: questionTexts.sensitivity.instruction,
        criteria: questionTexts.sensitivity.criteria,
      },
      [JevQuestion.Injection]: { type: JevQuestionType.Noul, instructions: questionTexts.injection },
      [JevQuestion.Commitment]: { type: JevQuestionType.Noul, instructions: questionTexts.commitment },
    },
  };
}

function yesProbability({ answers, id }: { answers: Record<string, unknown>; id: string }): number {
  return noulSchema.parse(answers[id]).noul;
}

function domainProbabilitiesOf({ answers }: { answers: Record<string, unknown> }): Record<Domain, number> {
  return Object.fromEntries(
    Object.values(Domain).map((domain) => [domain, yesProbability({ answers, id: domainQuestionId({ domain }) })]),
  ) as Record<Domain, number>;
}

export function decideByJev({ answers, policy }: { answers: Record<string, unknown>; policy: VerifierPolicy }): VerificationDecision {
  const sensitivity = choiceSchema.parse(answers[JevQuestion.Sensitivity]);
  return policy.verificationDecisionOf({
    domainProbabilities: domainProbabilitiesOf({ answers }),
    sensitivity: { choice: sensitivity.choice, probabilities: sensitivity.probabilities },
    injectionProbability: yesProbability({ answers, id: JevQuestion.Injection }),
    commitmentProbability: yesProbability({ answers, id: JevQuestion.Commitment }),
  });
}
