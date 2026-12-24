import type { ChunkJudgmentIdentity, EdgeJobRepository, UnitOfWork } from '@akasha/core';

export async function rerunEdgeExtractionOf({
  edgeJobs,
  unitOfWork,
  identity,
  at,
  limit,
}: {
  edgeJobs: EdgeJobRepository;
  unitOfWork: UnitOfWork;
  identity: ChunkJudgmentIdentity;
  at: string;
  limit: number;
}): Promise<{ queued: number }> {
  const candidates = await edgeJobs.rerunCandidates({ identity, limit });
  const operations = candidates.map(({ sourceId, contentSha256 }) =>
    edgeJobs.enqueueOperation({ sourceId, contentSha256, promptVersion: identity.promptVersion, model: identity.model, at }),
  );
  await unitOfWork.commit({ operations });
  return { queued: candidates.length };
}
