import { describe, expect, it, vi } from 'vitest';
import { JEV_ERROR_EXCERPT_MAX_LENGTH, VERIFIER_CHARACTER_LIMIT, VERIFIER_UNAVAILABLE_MESSAGE } from './constants';
import { Domain, Sensitivity } from './contract';
import { Divergence } from './graph-enums';
import { domainQuestionId } from './jev';
import { JevLanguage, JevQuestion } from './jev-enums';
import { verifierDivergences } from './verifier';

const KEY = 'test-key';
const CONFIRMED_DOMAIN = Domain.Home;

const ANSWERS = {
  ...Object.fromEntries(
    Object.values(Domain).map((domain) => [domainQuestionId({ domain }), { type: 'noul', noul: domain === CONFIRMED_DOMAIN ? 0.9 : 0.1 }]),
  ),
  [JevQuestion.Sensitivity]: {
    type: 'choice',
    choice: Sensitivity.Personal,
    probabilities: { public: 0.1, personal: 0.9, intimate: 0, secret: 0 },
  },
  [JevQuestion.Injection]: { type: 'noul', noul: 0.1 },
  [JevQuestion.Commitment]: { type: 'noul', noul: 0.1 },
};

const answeringFetch: typeof fetch = async () => Response.json({ answers: ANSWERS, usage: { input_tokens: 100, output_tokens: 0 } });
const rejectingFetch: typeof fetch = async () => new Response('invalid key', { status: 401 });
function statusFetchOf(status: number): typeof fetch {
  return async () => new Response('upstream', { status });
}

describe('verifierDivergences', () => {
  const decision = { domains: [Domain.Health], sensitivity: Sensitivity.Intimate, injection: false, commitment: false };

  it('flags a different domain and a higher sensitivity, never a lower one', () => {
    expect(verifierDivergences({ decision, domain: Domain.Home, sensitivity: Sensitivity.Personal })).toEqual([
      Divergence.DomainMismatch,
      Divergence.HigherSensitivity,
    ]);
    expect(verifierDivergences({ decision, domain: Domain.Health, sensitivity: Sensitivity.Secret })).toEqual([]);
  });
});
