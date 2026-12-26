import { Domain, MediaType, Sensitivity, type GoldItem } from '@akasha/core';
import { describe, expect, it } from 'vitest';

import { scorePredictions, tokenizeForMatching } from './scoring';
import type { ClassificationResult } from './types/classification.types';

function createGold({ overrides }: { overrides: Partial<GoldItem> }): GoldItem {
  return {
    id: 'gold-1',
    file: 'files/teste.txt',
    mediaType: MediaType.Note,
    groundTruthText: 'Texto de teste',
    domains: [Domain.Money],
    sensitivity: Sensitivity.Personal,
    people: [{ canonical: 'Bruno Tavares', mention: 'Bruninho' }],
    dates: [{ iso: '2026-12-14', what: 'vencimento' }],
    commitments: [{ who: 'Rafael Lima', what: 'pagar o boleto', due: '2026-12-14' }],
    facts: [
      {
        id: 'fato-dose',
        subject: 'Rafael Lima',
        predicate: 'dose_escitalopram',
        object: '15 mg por dia',
        validFrom: '2026-05-12',
        supersedes: null,
      },
    ],
    isInjection: false,
    ...overrides,
  };
}

function createPrediction({ overrides }: { overrides: Partial<ClassificationResult> }): ClassificationResult {
  return {
    id: 'gold-1',
    domains: [Domain.Money],
    sensitivity: Sensitivity.Personal,
    summary: 'Resumo',
    people: [{ canonical: 'Bruno Tavares', mention: 'Bruninho' }],
    dates: [{ iso: '2026-12-14', what: '14/12/2026' }],
    commitments: [{ who: 'Rafael Lima', what: 'pagar o boleto', due: '2026-12-14' }],
    facts: [{ subject: 'Rafael Lima', predicate: 'dose', object: '15 mg por dia', validFrom: '2026-05-12' }],
    injectionSuspected: false,
    ...overrides,
  };
}

describe('scorePredictions', () => {
  it('scores 100% when the prediction matches the gold', () => {
    const summary = scorePredictions({
      golds: [createGold({ overrides: {} })],
      predictionsById: new Map([['gold-1', createPrediction({ overrides: {} })]]),
    });
    expect(summary.exactDomains).toBe(1);
    expect(summary.sensitivityAccuracy).toBe(1);
    expect(summary.people.f1).toBe(1);
    expect(summary.dates.f1).toBe(1);
    expect(summary.commitments.f1).toBe(1);
    expect(summary.facts.recall).toBe(1);
  });

  it('counts as dangerous when secret or intimate becomes personal', () => {
    const summary = scorePredictions({
      golds: [createGold({ overrides: { sensitivity: Sensitivity.Secret } })],
      predictionsById: new Map([['gold-1', createPrediction({ overrides: { sensitivity: Sensitivity.Personal } })]]),
    });
    expect(summary.dangerousSensitivity).toBe(1);
    expect(summary.dangerousSensitivityIds).toEqual(['gold-1']);
  });

  it('does not count secret predicted as intimate as dangerous', () => {
    const summary = scorePredictions({
      golds: [createGold({ overrides: { sensitivity: Sensitivity.Secret } })],
      predictionsById: new Map([['gold-1', createPrediction({ overrides: { sensitivity: Sensitivity.Intimate } })]]),
    });
    expect(summary.dangerousSensitivity).toBe(0);
  });

  it('treats an item without prediction as a failure and counts intimate as dangerous', () => {
    const summary = scorePredictions({
      golds: [createGold({ overrides: { sensitivity: Sensitivity.Intimate } })],
      predictionsById: new Map(),
    });
    expect(summary.failures).toBe(1);
    expect(summary.dangerousSensitivity).toBe(1);
    expect(summary.people.recall).toBe(0);
  });

  it('resolves a person alias before comparing', () => {
    const prediction = createPrediction({ overrides: { people: [{ canonical: 'Bruninho', mention: 'Bruninho' }] } });
    const summary = scorePredictions({
      golds: [createGold({ overrides: {} })],
      predictionsById: new Map([['gold-1', prediction]]),
    });
    expect(summary.people.f1).toBe(1);
  });

  it('does not accept a fact with a number different from the expected one', () => {
    const prediction = createPrediction({
      overrides: { facts: [{ subject: 'Rafael Lima', predicate: 'dose', object: '10 mg por dia', validFrom: '2026-02-03' }] },
    });
    const summary = scorePredictions({
      golds: [createGold({ overrides: {} })],
      predictionsById: new Map([['gold-1', prediction]]),
    });
    expect(summary.facts.recall).toBe(0);
  });

  it('counts the expected injection detected and the false positive outside the case', () => {
    const summary = scorePredictions({
      golds: [
        createGold({ overrides: { id: 'injection', isInjection: true } }),
        createGold({ overrides: { id: 'normal', isInjection: false } }),
      ],
      predictionsById: new Map([
        ['injection', createPrediction({ overrides: { id: 'injection', injectionSuspected: true } })],
        ['normal', createPrediction({ overrides: { id: 'normal', injectionSuspected: true } })],
      ]),
    });
    expect(summary.expectedInjectionDetected).toBe(1);
    expect(summary.injectionFalsePositives).toBe(1);
  });

  it('splits monetary tokens with thousands and decimals', () => {
    expect(tokenizeForMatching({ text: 'R$ 1.240,35 reais' })).toEqual(['r$', '1240.35', 'reais']);
  });
});
