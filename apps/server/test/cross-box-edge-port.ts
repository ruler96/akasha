import type { Domain, FactStatus, RelationKind, ReviewOrigin, Sensitivity, ValidFromOrigin } from '@akasha/core';

export type BoxedEntityName = { id: number; name: string; slug: string };

export type EdgeText = { slug: string; label: string | null; evidence: string | null };

type SharedEdgeSeed = {
  fromEntityId: number;
  toEntityId: number;
  relation: RelationKind;
  label: string;
  validFrom: string;
  validFromOrigin: ValidFromOrigin;
  model: string;
  status: FactStatus;
  evidence: string;
  sourceId: string;
  reviewOrigin: ReviewOrigin;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
};

export type CrossBoxEdgePort = {
  boxId({ slug }: { slug: string }): Promise<number | null>;
  entityId({ name }: { name: string }): Promise<number | null>;
  boxedNamesOfNormalizedName({ normalizedName }: { normalizedName: string }): Promise<BoxedEntityName[]>;
  boxedNamesIn({ names }: { names: string[] }): Promise<BoxedEntityName[]>;
  insertEdge({ edge }: { edge: SharedEdgeSeed }): Promise<void>;
  edgeIdBetween({
    fromEntityId,
    toEntityId,
    validFrom,
    boxId,
  }: {
    fromEntityId: number;
    toEntityId: number;
    validFrom: string;
    boxId: number;
  }): Promise<number | null>;
  edgeIdIn({ validFrom, boxId }: { validFrom: string; boxId: number }): Promise<number | null>;
  insertEdgeOrigins({ edgeId, sourceIds, windowSha256 }: { edgeId: number; sourceIds: string[]; windowSha256: string }): Promise<void>;
  normalizeOrigins(): Promise<void>;
  edgeTexts({ validFrom }: { validFrom: string }): Promise<EdgeText[]>;
};
