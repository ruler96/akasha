import type { BoxRecord } from '../../src/types/boxes.types';
import { Domain, Sensitivity } from '../../src/contract';
import { DATABASE_FALSE, DATABASE_TRUE } from '../../src/constants';
import type { ContractBox } from './entity-repository-contract';

export const OPEN_CONTRACT_BOX: ContractBox = { id: 1, slug: 'contract-open' };
export const RESTRICTED_CONTRACT_BOX: ContractBox = { id: 2, slug: 'contract-restricted' };
export const ARCHIVED_CONTRACT_BOX: ContractBox = { id: 3, slug: 'contract-archived' };
const CONTRACT_ARCHIVED_AT = '2026-12-20T09:00:00.000Z';

function boxRecordOf({ box, restricted, archivedAt }: { box: ContractBox; restricted: number; archivedAt: string | null }): BoxRecord {
  return {
    id: box.id,
    slug: box.slug,
    name: box.slug,
    description: null,
    domain: Domain.Work,
    sensitivity: Sensitivity.Public,
    restricted,
    archivedAt,
  };
}

export function contractBoxRecords(): BoxRecord[] {
  return [
    boxRecordOf({ box: OPEN_CONTRACT_BOX, restricted: DATABASE_FALSE, archivedAt: null }),
    boxRecordOf({ box: RESTRICTED_CONTRACT_BOX, restricted: DATABASE_TRUE, archivedAt: null }),
    boxRecordOf({ box: ARCHIVED_CONTRACT_BOX, restricted: DATABASE_FALSE, archivedAt: CONTRACT_ARCHIVED_AT }),
  ];
}
