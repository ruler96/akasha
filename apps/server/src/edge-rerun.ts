import type { ChunkJudgmentIdentity, EdgeJobRepository, EdgeOriginRepository, UnitOfWork } from '@akasha/core';

export async function rerunEdgeExtractionOf({
  edgeJobs,
  edgeOriginRepository,
  unitOfWork,
  identity,
  at,
  limit,
}: {
  edgeJobs: EdgeJobRepository;
  edgeOriginRepository: EdgeOriginRepository;
  unitOfWork: UnitOfWork;
  identity: ChunkJudgmentIdentity;
  at: string;
  limit: number;
}): Promise<{ queued: number }> {
  const candidates = await edgeJobs.rerunCandidates({ identity, limit });
  const operations = candidates.flatMap(({ sourceId, contentSha256 }) => [
    edgeOriginRepository.replaceSourceOperation({ sourceId }),
    edgeJobs.enqueueOperation({ sourceId, contentSha256, promptVersion: identity.promptVersion, model: identity.model, at }),
  ]);
  await unitOfWork.commit({ operations });
  return { queued: candidates.length };
}
