import { VerificationLanguage } from './verification-language';
import {
  ENGLISH_VERIFICATION_QUESTION_TEXTS,
  PORTUGUESE_VERIFICATION_QUESTION_TEXTS,
  type VerificationQuestionTexts,
} from './prompts/verification-questions.prompt';

export const VERIFICATION_QUESTION_TEXTS: Record<VerificationLanguage, VerificationQuestionTexts> = {
  [VerificationLanguage.Portuguese]: PORTUGUESE_VERIFICATION_QUESTION_TEXTS,
  [VerificationLanguage.English]: ENGLISH_VERIFICATION_QUESTION_TEXTS,
};
