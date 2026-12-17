import { describe, expect, it } from 'vitest';
import { AgentRole, Domain, Sensitivity } from './contract';
import { domainsAllowedFor, roleDescription, sensitivitiesAllowedFor } from './policy';

describe('role policy', () => {
  it('owner sees every domain up to secret', () => {
    expect(domainsAllowedFor({ role: AgentRole.Owner })).toEqual(Object.values(Domain));
    expect(sensitivitiesAllowedFor({ role: AgentRole.Owner })).toEqual(Object.values(Sensitivity));
  });

  it('mentor sees every domain but never secret', () => {
    expect(domainsAllowedFor({ role: AgentRole.Mentor })).toEqual(Object.values(Domain));
    expect(sensitivitiesAllowedFor({ role: AgentRole.Mentor })).not.toContain(Sensitivity.Secret);
  });

  it('legal sees secret only inside its domains', () => {
    expect(domainsAllowedFor({ role: AgentRole.Legal })).toEqual([Domain.Legal, Domain.Work, Domain.Money]);
    expect(sensitivitiesAllowedFor({ role: AgentRole.Legal })).toContain(Sensitivity.Secret);
  });

  it('content sees only public ideas', () => {
    expect(domainsAllowedFor({ role: AgentRole.Content })).toEqual([Domain.Ideas]);
    expect(sensitivitiesAllowedFor({ role: AgentRole.Content })).toEqual([Sensitivity.Public]);
  });

  it('finance and chief of staff stop at personal', () => {
    expect(sensitivitiesAllowedFor({ role: AgentRole.Finance })).toEqual([Sensitivity.Public, Sensitivity.Personal]);
    expect(sensitivitiesAllowedFor({ role: AgentRole.ChiefOfStaff })).toEqual([Sensitivity.Public, Sensitivity.Personal]);
  });

  it('describes every role from the policy table', () => {
    expect(roleDescription({ role: AgentRole.Owner })).toBe('all domains, up to secret');
    expect(roleDescription({ role: AgentRole.Content })).toBe('ideas, up to public');
    expect(roleDescription({ role: AgentRole.Legal })).toBe('legal, work, money, up to secret');
  });
});
