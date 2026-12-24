export type CrossBoxCounts = {
  originsAcrossBoxes: number;
  edgesOwnedAcrossBoxes: number;
};

export type CrossBoxCountRepository = {
  counts: () => Promise<CrossBoxCounts>;
};
