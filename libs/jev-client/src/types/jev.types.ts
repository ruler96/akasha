import type { Sensitivity } from '@akasha/core';
import type { JevQuestionType } from '../adapters/jev-questions';
export type NoulQuestion = { type: JevQuestionType.Noul; instructions: string };

type ChoiceQuestion = { type: JevQuestionType.Choice; instructions: string; criteria: Record<Sensitivity, string> };

export type JevBody = { model: string; state: string; questions: Record<string, NoulQuestion | ChoiceQuestion> };
