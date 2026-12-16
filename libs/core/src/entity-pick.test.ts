import { describe, expect, it } from 'vitest';
import { Domain, Sensitivity } from './contract';
import { pickEntity, type EntityCandidate } from './entity-pick';

function candidate({ entityId, domain, sensitivity }: { entityId: number; domain: Domain; sensitivity: Sensitivity }): EntityCandidate {
  return { entityId, name: 'Ana', kind: 'person', domain, sensitivity };
}

const WORK_PERSONAL = candidate({ entityId: 7, domain: Domain.Work, sensitivity: Sensitivity.Personal });
const HOME_INTIMATE = candidate({ entityId: 5, domain: Domain.Home, sensitivity: Sensitivity.Intimate });
const HEALTH_INTIMATE = candidate({ entityId: 3, domain: Domain.Health, sensitivity: Sensitivity.Intimate });

describe('pickEntity', () => {
  it('returns null without candidates', () => {
    expect(pickEntity({ candidates: [], scope: null })).toBeNull();
  });

  it('prefers the entity in the scope of the current intake', () => {
    const picked = pickEntity({
      candidates: [HOME_INTIMATE, WORK_PERSONAL],
      scope: { domain: Domain.Work, sensitivity: Sensitivity.Personal },
    });
    expect(picked).toEqual({ entityId: 7, name: 'Ana', kind: 'person' });
  });

  it('otherwise takes the highest sensitivity, then the lowest id', () => {
    expect(pickEntity({ candidates: [WORK_PERSONAL, HOME_INTIMATE], scope: null })?.entityId).toBe(5);
    expect(pickEntity({ candidates: [HOME_INTIMATE, HEALTH_INTIMATE, WORK_PERSONAL], scope: null })?.entityId).toBe(3);
  });

  it('does not depend on the order of the candidates', () => {
    const forward = pickEntity({ candidates: [HOME_INTIMATE, HEALTH_INTIMATE], scope: null });
    const backward = pickEntity({ candidates: [HEALTH_INTIMATE, HOME_INTIMATE], scope: null });
    expect(forward).toEqual(backward);
  });
});
