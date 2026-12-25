import { Domain, MediaType, Sensitivity, type VerificationDecision } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { classifyHybrid, neverDowngrade } from './hybrid';

describe('neverDowngrade', () => {
  it('never falls below what the rules say', () => {
    expect(neverDowngrade({ rules: Sensitivity.Intimate, verifier: Sensitivity.Personal })).toBe(Sensitivity.Intimate);
    expect(neverDowngrade({ rules: Sensitivity.Personal, verifier: Sensitivity.Secret })).toBe(Sensitivity.Secret);
    expect(neverDowngrade({ rules: Sensitivity.Secret, verifier: Sensitivity.Intimate })).toBe(Sensitivity.Intimate);
  });
});

describe('classifyHybrid', () => {
  const item = { id: 'item-1', mediaType: MediaType.Note, text: 'Rafael vai pagar o boleto do apto até 10/09/2026.' };
  const decision: VerificationDecision = { domains: [Domain.Money], sensitivity: Sensitivity.Personal, injection: false, commitment: true };

  it('takes domains, sensitivity and injection from the verifier and the rest from the rules', () => {
    const classification = classifyHybrid({ item, decision });
    expect(classification.domains).toEqual([Domain.Money]);
    expect(classification.injectionSuspected).toBe(false);
    expect(classification.people.map((person) => person.canonical)).toEqual(['Rafael Lima']);
    expect(classification.dates.map((date) => date.iso)).toEqual(['2026-09-10']);
    expect(classification.commitments).toHaveLength(1);
  });

  it('drops the rules commitments when the verifier sees no commitment', () => {
    expect(classifyHybrid({ item, decision: { ...decision, commitment: false } }).commitments).toEqual([]);
  });

  it('keeps the rules sensitivity when it is higher', () => {
    const healthItem = { ...item, text: 'Consulta com o dentista em 10/09/2026.' };
    expect(classifyHybrid({ item: healthItem, decision }).sensitivity).toBe(Sensitivity.Intimate);
  });
});
