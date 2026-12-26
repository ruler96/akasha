import { DATABASE_FALSE, type SourceEligibility } from '@akasha/core';

export function sourceEligibilitySql({ rule, prefix }: { rule: SourceEligibility; prefix: string }): string {
  const supersededCondition = rule.excludeSuperseded ? ` AND ${prefix}superseded_by IS NULL` : '';
  const injectionCondition = rule.excludeInjectionSuspected ? ` AND ${prefix}injection_suspected = ${DATABASE_FALSE}` : '';
  return `${supersededCondition}${injectionCondition}`;
}
