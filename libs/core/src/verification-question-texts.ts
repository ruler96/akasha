import { VerificationLanguage } from './verification-language';
import { ENGLISH_VERIFICATION_QUESTION_TEXTS, PORTUGUESE_VERIFICATION_QUESTION_TEXTS } from './prompts/verification-questions.prompt';
import type { VerificationQuestionTexts } from './types/verification-questions.types';

export const VERIFICATION_QUESTION_TEXTS: Record<VerificationLanguage, VerificationQuestionTexts> = {
  [VerificationLanguage.Portuguese]: PORTUGUESE_VERIFICATION_QUESTION_TEXTS,
  [VerificationLanguage.English]: ENGLISH_VERIFICATION_QUESTION_TEXTS,
};
