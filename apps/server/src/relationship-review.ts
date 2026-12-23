import type { GraphReadModel, GraphRepository, UnitOfWork, BoxScope } from '@akasha/core';
import { RELATIONSHIP_ACCEPT_BATCH_SIZE } from './constants';

export async function acceptProposedRelationships({
  graphReadModel,
  graphRepository,
  unitOfWork,
  boxScope,
}: {
  graphReadModel: GraphReadModel;
  graphRepository: GraphRepository;
  unitOfWork: UnitOfWork;
  boxScope: BoxScope;
}): Promise<void> {
  const proposedEdgeIds = await graphReadModel.proposedEdgeIds({ limit: 1, boxScope });
  if (proposedEdgeIds.length === 0) return;
  await unitOfWork.commit({ operations: [graphRepository.acceptAutomaticallyOperation({ limit: RELATIONSHIP_ACCEPT_BATCH_SIZE })] });
  return acceptProposedRelationships({ graphReadModel, graphRepository, unitOfWork, boxScope });
}
