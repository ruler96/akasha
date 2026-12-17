import { ALL_DOMAINS_LABEL } from './constants';
import { AgentRole, Domain, Sensitivity } from './contract';

export type RolePolicy = { domains: Domain[]; maxSensitivity: Sensitivity };

export const SENSITIVITY_ORDER: Sensitivity[] = [Sensitivity.Public, Sensitivity.Personal, Sensitivity.Intimate, Sensitivity.Secret];

export const POLICY_BY_ROLE: Record<AgentRole, RolePolicy> = {
  [AgentRole.Owner]: { domains: Object.values(Domain), maxSensitivity: Sensitivity.Secret },
  [AgentRole.Mentor]: { domains: Object.values(Domain), maxSensitivity: Sensitivity.Intimate },
  [AgentRole.Legal]: { domains: [Domain.Legal, Domain.Work, Domain.Money], maxSensitivity: Sensitivity.Secret },
  [AgentRole.Finance]: { domains: [Domain.Money, Domain.Work, Domain.Home], maxSensitivity: Sensitivity.Personal },
  [AgentRole.Health]: { domains: [Domain.Health, Domain.Mind], maxSensitivity: Sensitivity.Intimate },
  [AgentRole.Content]: { domains: [Domain.Ideas], maxSensitivity: Sensitivity.Public },
  [AgentRole.ChiefOfStaff]: {
    domains: [Domain.Work, Domain.Relationships, Domain.Home, Domain.Money, Domain.Ideas],
    maxSensitivity: Sensitivity.Personal,
  },
};

export function sensitivitiesAllowedFor({ role }: { role: AgentRole }): Sensitivity[] {
  const limit = SENSITIVITY_ORDER.indexOf(POLICY_BY_ROLE[role].maxSensitivity);
  return SENSITIVITY_ORDER.slice(0, limit + 1);
}

export function domainsAllowedFor({ role }: { role: AgentRole }): Domain[] {
  return POLICY_BY_ROLE[role].domains;
}

export function roleCanSee({ role, domain, sensitivity }: { role: AgentRole; domain: Domain; sensitivity: Sensitivity }): boolean {
  return domainsAllowedFor({ role }).includes(domain) && sensitivitiesAllowedFor({ role }).includes(sensitivity);
}

export function roleDescription({ role }: { role: AgentRole }): string {
  const { domains, maxSensitivity } = POLICY_BY_ROLE[role];
  const scope = domains.length === Object.values(Domain).length ? ALL_DOMAINS_LABEL : domains.join(', ');
  return `${scope}, up to ${maxSensitivity}`;
}
