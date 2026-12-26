type CopyCheckEdge = { box: number; label: string | null; evidence: string | null };

type CopyCheckCounts = { sharedEvidence: number; sameLabel: number };

export type CopyCheckPort = {
  countsOf({ edges }: { edges: CopyCheckEdge[] }): Promise<CopyCheckCounts>;
};
