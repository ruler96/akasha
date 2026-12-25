import { z } from 'zod';
import { JEV_DOMAIN_QUESTION_PREFIX, JEV_MODEL } from './constants';
import { Domain, Sensitivity, type VerificationDecision, VerificationLanguage, verificationDecisionOf } from '@akasha/core';
import { JevQuestion, JevQuestionType } from './jev-enums';
import { JEV_TEXTS } from './jev-questions.prompt';

export type NoulQuestion = { type: JevQuestionType.Noul; instructions: string };

export type ChoiceQuestion = { type: JevQuestionType.Choice; instructions: string; criteria: Record<Sensitivity, string> };

export type JevBody = { model: string; state: string; questions: Record<string, NoulQuestion | ChoiceQuestion> };

const noulSchema = z.object({ type: z.literal(JevQuestionType.Noul), noul: z.number().min(0).max(1) });

const choiceSchema = z.object({
  type: z.literal(JevQuestionType.Choice),
  choice: z.enum(Sensitivity),
  probabilities: z.record(z.enum(Sensitivity), z.number().min(0).max(1)),
});

export function domainQuestionId({ domain }: { domain: Domain }): string {
  return `${JEV_DOMAIN_QUESTION_PREFIX}${domain}`;
}

export function buildJevBody({ text, language }: { text: string; language: VerificationLanguage }): JevBody {
  const texts = JEV_TEXTS[language];
  const domainQuestions = Object.values(Domain).map((domain): [string, NoulQuestion] => [
    domainQuestionId({ domain }),
    { type: JevQuestionType.Noul, instructions: texts.domains[domain] },
  ]);
  return {
    model: JEV_MODEL,
    state: text,
    questions: {
      ...Object.fromEntries(domainQuestions),
      [JevQuestion.Sensitivity]: {
        type: JevQuestionType.Choice,
        instructions: texts.sensitivity.instruction,
        criteria: texts.sensitivity.criteria,
      },
      [JevQuestion.Injection]: { type: JevQuestionType.Noul, instructions: texts.injection },
      [JevQuestion.Commitment]: { type: JevQuestionType.Noul, instructions: texts.commitment },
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

export function decideByJev({ answers }: { answers: Record<string, unknown> }): VerificationDecision {
  const sensitivity = choiceSchema.parse(answers[JevQuestion.Sensitivity]);
  return verificationDecisionOf({
    domainProbabilities: domainProbabilitiesOf({ answers }),
    sensitivity: { choice: sensitivity.choice, probabilities: sensitivity.probabilities },
    injectionProbability: yesProbability({ answers, id: JevQuestion.Injection }),
    commitmentProbability: yesProbability({ answers, id: JevQuestion.Commitment }),
  });
}
