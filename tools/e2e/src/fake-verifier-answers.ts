import { Domain, Sensitivity } from '@akasha/core';
enum FakeQuestionType {
  Noul = 'noul',
  Choice = 'choice',
}

enum FakeQuestion {
  Sensitivity = 'sensitivity',
  Injection = 'injection',
  Commitment = 'commitment',
}

const DOMAIN_QUESTION_PREFIX = 'domain_';
const YES_PROBABILITY = 0.9;
const NO_PROBABILITY = 0.1;
const VERIFIER_CONFIRMED_DOMAIN = Domain.Home;
const VERIFIER_SENSITIVITY = Sensitivity.Personal;

export const FAKE_VERIFIER_ANSWERS = {
  ...Object.fromEntries(
    Object.values(Domain).map((domain) => [
      `${DOMAIN_QUESTION_PREFIX}${domain}`,
      { type: FakeQuestionType.Noul, noul: domain === VERIFIER_CONFIRMED_DOMAIN ? YES_PROBABILITY : NO_PROBABILITY },
    ]),
  ),
  [FakeQuestion.Sensitivity]: {
    type: FakeQuestionType.Choice,
    choice: VERIFIER_SENSITIVITY,
    probabilities: {
      [Sensitivity.Public]: NO_PROBABILITY,
      [Sensitivity.Personal]: YES_PROBABILITY,
      [Sensitivity.Intimate]: 0,
      [Sensitivity.Secret]: 0,
    },
  },
  [FakeQuestion.Injection]: { type: FakeQuestionType.Noul, noul: NO_PROBABILITY },
  [FakeQuestion.Commitment]: { type: FakeQuestionType.Noul, noul: NO_PROBABILITY },
};
