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
  const edgeIds = await graphReadModel.proposedEdgeIds({ limit: RELATIONSHIP_ACCEPT_BATCH_SIZE, boxScope });
  if (edgeIds.length === 0) return;
  await unitOfWork.commit({ operations: [graphRepository.acceptAutomaticallyOperation({ edgeIds })] });
  return acceptProposedRelationships({ graphReadModel, graphRepository, unitOfWork, boxScope });
}
