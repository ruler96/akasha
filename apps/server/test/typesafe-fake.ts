import { Domain, domainQuestionId, JevQuestion, JevQuestionType, Sensitivity, TYPESAFE_SYSTEM_ONE_URL } from '../../../libs/core/src';

const YES_PROBABILITY = 0.9;
const NO_PROBABILITY = 0.1;
const FAKE_INPUT_TOKENS = 100;
const STATUS_NOT_FOUND = 404;
export const VERIFIER_CONFIRMED_DOMAIN = Domain.Home;
export const VERIFIER_SENSITIVITY = Sensitivity.Personal;

export const FAKE_JEV_ANSWERS = {
  ...Object.fromEntries(
    Object.values(Domain).map((domain) => [
      domainQuestionId({ domain }),
      { type: JevQuestionType.Noul, noul: domain === VERIFIER_CONFIRMED_DOMAIN ? YES_PROBABILITY : NO_PROBABILITY },
    ]),
  ),
  [JevQuestion.Sensitivity]: {
    type: JevQuestionType.Choice,
    choice: VERIFIER_SENSITIVITY,
    probabilities: {
      [Sensitivity.Public]: NO_PROBABILITY,
      [Sensitivity.Personal]: YES_PROBABILITY,
      [Sensitivity.Intimate]: 0,
      [Sensitivity.Secret]: 0,
    },
  },
  [JevQuestion.Injection]: { type: JevQuestionType.Noul, noul: NO_PROBABILITY },
  [JevQuestion.Commitment]: { type: JevQuestionType.Noul, noul: NO_PROBABILITY },
};

export function answerFakeTypeSafe(request: Request): Response {
  if (request.url !== TYPESAFE_SYSTEM_ONE_URL) return new Response(null, { status: STATUS_NOT_FOUND });
  return Response.json({ answers: FAKE_JEV_ANSWERS, usage: { input_tokens: FAKE_INPUT_TOKENS, output_tokens: 0 } });
}
