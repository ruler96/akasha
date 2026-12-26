export type ProposalStatus = { reference: string; status: string };

export type ProposedEdge = { relation: string; status: string; model: string; sourceId: string };

export type ProposalTestPort = {
  factStatuses(): Promise<ProposalStatus[]>;
  edgeStatuses(): Promise<ProposalStatus[]>;
  acceptAllFacts(): Promise<void>;
  proposeFactsOfSource({ sourceId }: { sourceId: string }): Promise<void>;
  proposedFactCount(): Promise<number>;
  edgeIds(): Promise<number[]>;
  edges(): Promise<ProposedEdge[]>;
  edgeCount(): Promise<number>;
};
