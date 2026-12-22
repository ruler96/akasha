import { Domain, Sensitivity } from '@akasha/core';
import { domainQuestionId, JevQuestion, JevQuestionType } from '@akasha/jev-client';

const YES_PROBABILITY = 0.9;
const NO_PROBABILITY = 0.1;
const VERIFIER_CONFIRMED_DOMAIN = Domain.Home;
const VERIFIER_SENSITIVITY = Sensitivity.Personal;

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
