import type { Domain, Sensitivity } from '@akasha/core';
import type { SourceDependentTable } from './enums';

export type EntityNameRow = { id: number; name: string; boxId: number };

export type DependentBoxRow = { boxId: number; domain: Domain; sensitivity: Sensitivity };

export type EdgeEndpointBoxes = { fromBox: number; toBox: number };

export type EntityNameTotal = { name: string; total: number };

export type BrainMovePort = {
  boxIdOf({ slug }: { slug: string }): Promise<number>;
  entityNameRows(): Promise<EntityNameRow[]>;
  dependentBoxRows({ table, sourceId }: { table: SourceDependentTable; sourceId: string }): Promise<DependentBoxRow[]>;
  factSubjectBoxIds({ sourceId }: { sourceId: string }): Promise<number[]>;
  edgeEndpointBoxes({ sourceId }: { sourceId: string }): Promise<EdgeEndpointBoxes[]>;
  foreignKeyViolations(): Promise<number>;
  entityNameTotals({ names }: { names: string[] }): Promise<EntityNameTotal[]>;
  countSourcesInBox({ boxSlug }: { boxSlug: string }): Promise<number>;
};
