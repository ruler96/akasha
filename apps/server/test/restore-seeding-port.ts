import type { ChunkJudgmentStage, ChunkKind, Domain, Sensitivity } from '@akasha/core';

type RestoreClientBox = { slug: string; domain: Domain; sensitivity: Sensitivity };

type RestoreClientRows = {
  box: RestoreClientBox;
  sourceExternalReference: string;
  windowSha256: string;
  judgmentKind: ChunkKind;
  judgmentStage: ChunkJudgmentStage;
};

type RestoreRendition = {
  sourceId: string;
  originalSha256: string;
  originalBytes: number;
  renditionSha256: string;
  renditionMime: string;
  renditionBytes: number;
  at: string;
};

type RestoreJudgedEdge = { validFrom: string; windowIndex: number; windowSha256: string; kind: ChunkKind };

type RestoreLinkablePair = { entityAId: number; entityBId: number };

type RestoreSplitPart = { externalReference: string; partIndex: number };

export type RestoreSeedingPort = {
  applyExtras(): Promise<void>;
  seedRendition({ rendition }: { rendition: RestoreRendition }): Promise<void>;
  seedClientRows({ rows }: { rows: RestoreClientRows }): Promise<void>;
  findLinkablePair(): Promise<RestoreLinkablePair | null>;
  seedFriendEdge({ pair }: { pair: RestoreLinkablePair }): Promise<void>;
  seedJudgedEdges({
    sourceExternalReference,
    judgedEdges,
  }: {
    sourceExternalReference: string;
    judgedEdges: RestoreJudgedEdge[];
  }): Promise<void>;
  linkSplitParts({ parentSourceId, parts }: { parentSourceId: string; parts: RestoreSplitPart[] }): Promise<void>;
  createFreshEntity(): Promise<number>;
};
