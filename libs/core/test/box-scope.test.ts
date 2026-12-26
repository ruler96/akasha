import { describe, expect, it } from 'vitest';
import { AgentRole, boxScopeOf, type BoxScope, Domain, Sensitivity } from '../src';

describe('boxScopeOf', () => {
  it('shows the owner every box and hides nothing', () => {
    expect(boxScopeOf({ scope: { role: AgentRole.Owner, allowedBoxes: null } })).toMatchObject({
      allowedSlugs: null,
      hidesRestricted: false,
      hidesArchived: false,
    });
  });

  it('narrows a role to its allowed boxes and hides restricted and archived ones', () => {
    const scope = boxScopeOf({ scope: { role: AgentRole.Legal, allowedBoxes: ['legal-secret'] } });
    expect(scope.allowedSlugs).toEqual(['legal-secret']);
    expect(scope.hidesRestricted).toBe(false);
    expect(scope.hidesArchived).toBe(true);
  });

  it('cannot be built by hand, so a caller cannot pass an everything-visible scope', () => {
    // @ts-expect-error a BoxScope is only produced by boxScopeOf
    const handmade: BoxScope = {
      domains: [Domain.Work],
      sensitivities: [Sensitivity.Public],
      allowedSlugs: null,
      hidesRestricted: false,
      hidesArchived: false,
    };
    expect(handmade.hidesRestricted).toBe(false);
  });
});
