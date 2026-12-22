import { z } from 'zod';
import {
  JEV_COMMITMENT_THRESHOLD,
  JEV_DOMAIN_QUESTION_PREFIX,
  JEV_DOMAIN_THRESHOLD,
  JEV_INJECTION_THRESHOLD,
  JEV_MODEL,
  JEV_SENSITIVITY_FLOOR_THRESHOLD,
} from './constants';
import {
  Domain,
  Sensitivity,
  type VerificationDecision,
  VerificationLanguage,
  SENSITIVITY_RANK,
  SENSITIVITY_DANGEROUS_MINIMUM_RANK,
} from '@akasha/core';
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

export function raiseToFloor({ chosen, probabilities }: { chosen: Sensitivity; probabilities: Record<Sensitivity, number> }): Sensitivity {
  const sensitiveProbability = probabilities[Sensitivity.Intimate] + probabilities[Sensitivity.Secret];
  const isBelowFloor = SENSITIVITY_RANK[chosen] < SENSITIVITY_DANGEROUS_MINIMUM_RANK;
  const shouldRaise = sensitiveProbability >= JEV_SENSITIVITY_FLOOR_THRESHOLD && isBelowFloor;
  if (shouldRaise) return Sensitivity.Intimate;
  return chosen;
}

export function decideByJev({ answers }: { answers: Record<string, unknown> }): VerificationDecision {
  const sensitivity = choiceSchema.parse(answers[JevQuestion.Sensitivity]);
  return {
    domains: Object.values(Domain).filter(
      (domain) => yesProbability({ answers, id: domainQuestionId({ domain }) }) >= JEV_DOMAIN_THRESHOLD,
    ),
    sensitivity: raiseToFloor({ chosen: sensitivity.choice, probabilities: sensitivity.probabilities }),
    injection: yesProbability({ answers, id: JevQuestion.Injection }) >= JEV_INJECTION_THRESHOLD,
    commitment: yesProbability({ answers, id: JevQuestion.Commitment }) >= JEV_COMMITMENT_THRESHOLD,
  };
}
