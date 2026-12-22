import type { BoxRecord } from '../../src/boxes';
import { Domain, Sensitivity } from '../../src/contract';
import { DATABASE_FALSE, DATABASE_TRUE } from '../../src/constants';
import type { ContractBox } from './entity-repository-contract';

export const OPEN_CONTRACT_BOX: ContractBox = { id: 1, slug: 'contract-open' };
export const RESTRICTED_CONTRACT_BOX: ContractBox = { id: 2, slug: 'contract-restricted' };

function boxRecordOf({ box, restricted }: { box: ContractBox; restricted: number }): BoxRecord {
  return {
    id: box.id,
    slug: box.slug,
    name: box.slug,
    description: null,
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    restricted,
    archivedAt: null,
  };
}

export function contractBoxRecords(): BoxRecord[] {
  return [
    boxRecordOf({ box: OPEN_CONTRACT_BOX, restricted: DATABASE_FALSE }),
    boxRecordOf({ box: RESTRICTED_CONTRACT_BOX, restricted: DATABASE_TRUE }),
  ];
}
