import type { Domain, Sensitivity } from '../contract';
import type { EntityCandidate } from './entity-pick.types';
import type { EntityRepository } from '../entity-repository-port';
import type { EntityRole } from '../graph-enums';

export type MemoryEntity = EntityCandidate & { canonicalName: string; originSourceId: string; role: EntityRole };

export type MemoryAlias = {
  normalizedAlias: string;
  alias: string;
  entityId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  originSourceId: string;
};

export type MemoryEntityRepository = EntityRepository & { entities: MemoryEntity[]; aliases: MemoryAlias[] };
