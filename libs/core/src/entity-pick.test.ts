import { describe, expect, it } from 'vitest';
import { Domain, Sensitivity } from './contract';
import { pickEntity } from './entity-pick';
import type { EntityCandidate } from './types/entity-pick.types';

function candidate({
  entityId,
  boxId,
  domain,
  sensitivity,
}: {
  entityId: number;
  boxId: number;
  domain: Domain;
  sensitivity: Sensitivity;
}): EntityCandidate {
  return { entityId, boxId, name: 'Ana', kind: 'person', domain, sensitivity };
}

const WORK_PERSONAL = candidate({ entityId: 7, boxId: 11, domain: Domain.Work, sensitivity: Sensitivity.Personal });
const HOME_INTIMATE = candidate({ entityId: 5, boxId: 22, domain: Domain.Home, sensitivity: Sensitivity.Intimate });
const HEALTH_INTIMATE = candidate({ entityId: 3, boxId: 33, domain: Domain.Health, sensitivity: Sensitivity.Intimate });

describe('pickEntity', () => {
  it('returns null without candidates', () => {
    expect(pickEntity({ candidates: [], scope: null })).toBeNull();
  });

  it('picks only an entity in the exact box of the current intake', () => {
    const picked = pickEntity({
      candidates: [HOME_INTIMATE, WORK_PERSONAL],
      scope: { boxId: 11 },
    });
    expect(picked).toEqual({ entityId: 7, name: 'Ana', kind: 'person', boxId: 11 });
  });

  it('returns null when no candidate is in the exact box', () => {
    expect(pickEntity({ candidates: [HOME_INTIMATE, WORK_PERSONAL], scope: { boxId: 99 } })).toBeNull();
  });

  it('without a scope takes the highest sensitivity, then the lowest id', () => {
    expect(pickEntity({ candidates: [WORK_PERSONAL, HOME_INTIMATE], scope: null })?.entityId).toBe(5);
    expect(pickEntity({ candidates: [HOME_INTIMATE, HEALTH_INTIMATE, WORK_PERSONAL], scope: null })?.entityId).toBe(3);
  });

  it('does not depend on the order of the candidates', () => {
    const forward = pickEntity({ candidates: [HOME_INTIMATE, HEALTH_INTIMATE], scope: null });
    const backward = pickEntity({ candidates: [HEALTH_INTIMATE, HOME_INTIMATE], scope: null });
    expect(forward).toEqual(backward);
  });
});
