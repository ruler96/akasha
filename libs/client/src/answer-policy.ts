import { assertAnswered, jsonOf } from './answer-status';
import { answerTextOf, toolTextOf } from './tool-answer';
import type { AnswerPolicy } from './types/answer-policy.types';

export const ANSWER_POLICY: AnswerPolicy = { assertAnswered, jsonOf, toolTextOf, answerTextOf };
