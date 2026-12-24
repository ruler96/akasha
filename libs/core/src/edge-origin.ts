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
};

export type EdgeOriginReplacementRequest = {
  sourceId: string;
};

export type EdgeOriginRepository = {
  originOperation: (request: EdgeOriginRequest) => WriteOperation;
  replaceSourceOperation: (request: EdgeOriginReplacementRequest) => WriteOperation;
};
