import { describe, expect, it } from 'vitest';
import { AgentRole, Domain, Sensitivity } from './contract';
import { domainsAllowedFor, roleCanSee, roleDescription, sensitivitiesAllowedFor } from './policy';

describe('role policy', () => {
  it('owner sees every domain up to secret', () => {
    expect(domainsAllowedFor({ role: AgentRole.Owner })).toEqual(Object.values(Domain));
    expect(sensitivitiesAllowedFor({ role: AgentRole.Owner })).toEqual(Object.values(Sensitivity));
  });

  it('mentor sees every domain but never secret', () => {
    expect(roleCanSee({ role: AgentRole.Mentor, domain: Domain.Health, sensitivity: Sensitivity.Intimate })).toBe(true);
    expect(roleCanSee({ role: AgentRole.Mentor, domain: Domain.Legal, sensitivity: Sensitivity.Secret })).toBe(false);
  });

  it('legal sees secret only inside its domains', () => {
    expect(roleCanSee({ role: AgentRole.Legal, domain: Domain.Legal, sensitivity: Sensitivity.Secret })).toBe(true);
    expect(roleCanSee({ role: AgentRole.Legal, domain: Domain.Health, sensitivity: Sensitivity.Public })).toBe(false);
  });

  it('content sees only public ideas', () => {
    expect(roleCanSee({ role: AgentRole.Content, domain: Domain.Ideas, sensitivity: Sensitivity.Public })).toBe(true);
    expect(roleCanSee({ role: AgentRole.Content, domain: Domain.Ideas, sensitivity: Sensitivity.Personal })).toBe(false);
    expect(roleCanSee({ role: AgentRole.Content, domain: Domain.Work, sensitivity: Sensitivity.Public })).toBe(false);
  });

  it('finance and chief of staff stop at personal', () => {
    expect(sensitivitiesAllowedFor({ role: AgentRole.Finance })).toEqual([Sensitivity.Public, Sensitivity.Personal]);
    expect(roleCanSee({ role: AgentRole.ChiefOfStaff, domain: Domain.Relationships, sensitivity: Sensitivity.Intimate })).toBe(false);
  });

  it('describes every role from the policy table', () => {
    expect(roleDescription({ role: AgentRole.Owner })).toBe('all domains, up to secret');
    expect(roleDescription({ role: AgentRole.Content })).toBe('ideas, up to public');
    expect(roleDescription({ role: AgentRole.Legal })).toBe('legal, work, money, up to secret');
  });
});
