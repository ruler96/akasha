import {
  EdgeRerunScope,
  type ChunkJudgmentIdentity,
  type ChunkJudgmentRepository,
  type EdgeJobRepository,
  type UnitOfWork,
  JOB_INITIAL_ATTEMPTS,
  JOB_RESET_ATTEMPTS,
} from '@akasha/core';

export async function rerunEdgeExtractionOf({
  scope,
  edgeJobs,
  chunkJudgments,
  unitOfWork,
  identity,
  at,
  limit,
}: {
  scope: EdgeRerunScope;
  edgeJobs: EdgeJobRepository;
  chunkJudgments: ChunkJudgmentRepository;
  unitOfWork: UnitOfWork;
  identity: ChunkJudgmentIdentity;
  at: string;
  limit: number;
}): Promise<{ queued: number; chunksCleared: number }> {
  if (scope === EdgeRerunScope.Failed) {
    return rerunFailedOf({ edgeJobs, chunkJudgments, unitOfWork, identity, at, limit });
  }
  if (scope === EdgeRerunScope.UngroundedClient) {
    return rerunUngroundedClientOf({ edgeJobs, chunkJudgments, unitOfWork, identity, at, limit });
  }
  const candidates = await edgeJobs.rerunCandidates({ identity, limit });
  const operations = candidates.map(({ sourceId, contentSha256 }) =>
    edgeJobs.enqueueOperation({
      sourceId,
      contentSha256,
      promptVersion: identity.promptVersion,
      model: identity.model,
      attempts: JOB_INITIAL_ATTEMPTS,
      at,
    }),
  );
  await unitOfWork.commit({ operations });
  return { queued: candidates.length, chunksCleared: 0 };
}

async function rerunFailedOf({
  edgeJobs,
  chunkJudgments,
  unitOfWork,
  identity,
  at,
  limit,
}: {
  edgeJobs: EdgeJobRepository;
  chunkJudgments: ChunkJudgmentRepository;
  unitOfWork: UnitOfWork;
  identity: ChunkJudgmentIdentity;
  at: string;
  limit: number;
}): Promise<{ queued: number; chunksCleared: number }> {
  const candidates = await edgeJobs.failedCandidates({ identity, limit });
  const judgmentKeys = (
    await Promise.all(
      candidates.map(({ sourceId }) => chunkJudgments.unoriginedFullKeys({ sourceId, promptVersion: identity.promptVersion })),
    )
  ).flat();
  const operations = [
    ...judgmentKeys.map((key) => chunkJudgments.deleteOperation(key)),
    ...candidates.map(({ sourceId, contentSha256 }) =>
      edgeJobs.requeueFailedJobOperation({
        sourceId,
        contentSha256,
        promptVersion: identity.promptVersion,
        model: identity.model,
        attempts: JOB_RESET_ATTEMPTS,
        at,
      }),
    ),
  ];
  await unitOfWork.commit({ operations });
  return { queued: candidates.length, chunksCleared: judgmentKeys.length };
}

async function rerunUngroundedClientOf({
  edgeJobs,
  chunkJudgments,
  unitOfWork,
  identity,
  at,
  limit,
}: {
  edgeJobs: EdgeJobRepository;
  chunkJudgments: ChunkJudgmentRepository;
  unitOfWork: UnitOfWork;
  identity: ChunkJudgmentIdentity;
  at: string;
  limit: number;
}): Promise<{ queued: number; chunksCleared: number }> {
  const candidates = await edgeJobs.ungroundedClientCandidates({ identity, limit });
  const judgmentKeys = (
    await Promise.all(
      candidates.map(({ sourceId }) => chunkJudgments.unoriginedFullKeys({ sourceId, promptVersion: identity.promptVersion })),
    )
  ).flat();
  const operations = [
    ...judgmentKeys.map((key) => chunkJudgments.deleteOperation(key)),
    ...candidates.flatMap(({ id, sourceId, contentSha256 }) => [
      edgeJobs.deleteJobOperation({ id }),
      edgeJobs.enqueueOperation({
        sourceId,
        contentSha256,
        promptVersion: identity.promptVersion,
        model: identity.model,
        attempts: JOB_INITIAL_ATTEMPTS,
        at,
      }),
    ]),
  ];
  await unitOfWork.commit({ operations });
  return { queued: candidates.length, chunksCleared: judgmentKeys.length };
}
