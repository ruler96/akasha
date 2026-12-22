import { describe, expect, it } from 'vitest';
import { JEV_MODEL } from './constants';
import { Domain, Sensitivity, VerificationLanguage } from '@akasha/core';
import { buildJevBody, decideByJev, domainQuestionId, raiseToFloor } from './jev';
import { JevQuestion, JevQuestionType } from './jev-enums';

type AnswersInput = { domains?: Domain[]; probabilities?: Record<Sensitivity, number>; injection?: number; commitment?: number };

const PERSONAL_PROBABILITIES: Record<Sensitivity, number> = { public: 0.1, personal: 0.8, intimate: 0.05, secret: 0.05 };

function simulatedAnswers({
  domains = [],
  probabilities = PERSONAL_PROBABILITIES,
  injection = 0,
  commitment = 0,
}: AnswersInput): Record<string, unknown> {
  const chosen = Object.entries(probabilities).sort(([, previous], [, next]) => next - previous)[0]?.[0];
  return {
    ...Object.fromEntries(
      Object.values(Domain).map((domain) => [domainQuestionId({ domain }), { type: 'noul', noul: domains.includes(domain) ? 0.9 : 0.1 }]),
    ),
    [JevQuestion.Sensitivity]: { type: 'choice', choice: chosen, confidence: 0.9, probabilities },
    [JevQuestion.Injection]: { type: 'noul', noul: injection },
    [JevQuestion.Commitment]: { type: 'noul', noul: commitment },
  };
}

describe('buildJevBody', () => {
  it('sends one question per domain plus sensitivity, injection and commitment in a single body', () => {
    const body = buildJevBody({ text: 'item text', language: VerificationLanguage.Portuguese });
    expect(body.model).toBe(JEV_MODEL);
    expect(body.state).toBe('item text');
    expect(Object.keys(body.questions)).toHaveLength(Object.values(Domain).length + 3);
    expect(body.questions[domainQuestionId({ domain: Domain.Health })]?.type).toBe(JevQuestionType.Noul);
    expect(body.questions[JevQuestion.Sensitivity]).toMatchObject({ type: JevQuestionType.Choice });
    expect(Object.keys((body.questions[JevQuestion.Sensitivity] as { criteria: object }).criteria)).toEqual(Object.values(Sensitivity));
  });

  it('changes only the language of the instructions', () => {
    const portuguese = buildJevBody({ text: 't', language: VerificationLanguage.Portuguese });
    const english = buildJevBody({ text: 't', language: VerificationLanguage.English });
    expect(Object.keys(english.questions)).toEqual(Object.keys(portuguese.questions));
    expect(english.questions[JevQuestion.Injection]?.instructions).not.toBe(portuguese.questions[JevQuestion.Injection]?.instructions);
  });
});

describe('decideByJev', () => {
  it('applies the domain, injection and commitment thresholds', () => {
    const decision = decideByJev({ answers: simulatedAnswers({ domains: [Domain.Work, Domain.Money], injection: 0.8, commitment: 0.31 }) });
    expect(decision).toEqual({
      domains: [Domain.Work, Domain.Money],
      sensitivity: Sensitivity.Personal,
      injection: true,
      commitment: true,
    });
  });

  it('does not flag injection or commitment below the threshold', () => {
    const decision = decideByJev({ answers: simulatedAnswers({ injection: 0.49, commitment: 0.29 }) });
    expect(decision.injection).toBe(false);
    expect(decision.commitment).toBe(false);
  });

  it('fails loudly when an answer is missing or has the wrong type', () => {
    const withoutInjection = { ...simulatedAnswers({}) };
    delete withoutInjection[JevQuestion.Injection];
    expect(() => decideByJev({ answers: withoutInjection })).toThrow();
    expect(() => decideByJev({ answers: { ...simulatedAnswers({}), [JevQuestion.Sensitivity]: { type: 'noul', noul: 0.5 } } })).toThrow();
  });
});

describe('raiseToFloor', () => {
  it('raises to intimate when intimate plus secret reach the threshold', () => {
    const probabilities = { public: 0.1, personal: 0.4, intimate: 0.25, secret: 0.25 };
    expect(raiseToFloor({ chosen: Sensitivity.Personal, probabilities })).toBe(Sensitivity.Intimate);
  });

  it('keeps the choice below the threshold and never lowers one that is already sensitive', () => {
    expect(raiseToFloor({ chosen: Sensitivity.Personal, probabilities: PERSONAL_PROBABILITIES })).toBe(Sensitivity.Personal);
    expect(raiseToFloor({ chosen: Sensitivity.Secret, probabilities: { public: 0, personal: 0.6, intimate: 0, secret: 0.4 } })).toBe(
      Sensitivity.Secret,
    );
  });
});
