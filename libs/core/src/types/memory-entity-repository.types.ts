import type { Domain, Sensitivity } from '../contract';
import type { EntityCandidate } from './entity-pick.types';
import type { EntityRepository } from '../entity-repository-port';
import type { EntityRole } from '../graph-enums';

export type RecordedEntity = EntityCandidate & { canonicalName: string; originSourceId: string; role: EntityRole };

type MemoryAlias = {
  normalizedAlias: string;
  alias: string;
  entityId: number;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  originSourceId: string;
};

export type MemoryEntityRepository = EntityRepository & { entities: RecordedEntity[]; aliases: MemoryAlias[] };

export type EntityState = { entities: RecordedEntity[]; aliases: MemoryAlias[]; lastEntityId: number };
