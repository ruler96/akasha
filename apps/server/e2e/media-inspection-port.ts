type MediaJobReason = { status: string; reason: string | null };

type MediaSettlement = { jobs: number; pending: number; open: number };

export type EndToEndMediaInspectionPort = {
  jobReasons({ ownerId, sourceId }: { ownerId: string; sourceId: string }): Promise<MediaJobReason[]>;
  settlement({ ownerId, sourceId, sha256 }: { ownerId: string; sourceId: string; sha256: string }): Promise<MediaSettlement | null>;
  jobStatusCounts({ ownerId, sourceId }: { ownerId: string; sourceId: string }): Promise<Record<string, number>>;
  renditionCount({ ownerId, sha256 }: { ownerId: string; sha256: string }): Promise<number>;
  preparationStatus({ ownerId, sha256 }: { ownerId: string; sha256: string }): Promise<string | null>;
  renditionMimeCounts({ ownerId, sha256 }: { ownerId: string; sha256: string }): Promise<Record<string, number>>;
  renditionShas({ ownerId, sha256, mime }: { ownerId: string; sha256: string; mime: string }): Promise<string[]>;
  sourceIdOfMedia({ ownerId, sha256 }: { ownerId: string; sha256: string }): Promise<string | null>;
  descendantSourceIds({ ownerId, sourceId }: { ownerId: string; sourceId: string }): Promise<string[]>;
};
