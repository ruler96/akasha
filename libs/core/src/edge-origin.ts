import type { RelationKind } from './contract';
import type { EntityReference } from './graph-writes';
import type { WriteOperation } from './unit-of-work';

export type EdgeKey = {
  from: EntityReference;
  to: EntityReference;
  relation: RelationKind;
  validFrom: string;
};

export type EdgeOriginRequest = {
  edgeKey: EdgeKey;
  sourceId: string;
  windowIndex: number | null;
  windowSha256: string | null;
  promptVersion: string | null;
};

export type EdgeOriginRetirementRequest = {
  sourceId: string;
  promptVersion: string;
};

export type EdgeOriginRepository = {
  originOperation: (request: EdgeOriginRequest) => WriteOperation;
  retireOlderOriginsOperation: (request: EdgeOriginRetirementRequest) => WriteOperation;
};
