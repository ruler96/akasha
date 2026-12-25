import type { EntityTarget, ResolvedEntity } from './types/graph-writes.types';
import { PREDICATE_SEPARATOR } from './constants';

export function targetOfEntity({ entity }: { entity: ResolvedEntity }): EntityTarget {
  return { name: entity.name, reference: { entityId: entity.entityId } };
}

export function factIndexText({ subjectName, predicate, object }: { subjectName: string; predicate: string; object: string }): string {
  return `${subjectName} ${predicate.replace(PREDICATE_SEPARATOR, ' ')} ${object}`;
}
