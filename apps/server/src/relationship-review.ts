import { edgeAutoAcceptRuleOf, type GraphReadModel, type GraphRepository, type UnitOfWork, type BoxScope } from '@akasha/core';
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
}): Promise<number> {
  const batchEdgeIds = await graphReadModel.proposedEdgeIds({
    limit: RELATIONSHIP_ACCEPT_BATCH_SIZE,
    boxScope,
    rule: edgeAutoAcceptRuleOf(),
  });
  if (batchEdgeIds.length === 0) return 0;
  await unitOfWork.commit({
    operations: [graphRepository.acceptAutomaticallyOperation({ limit: RELATIONSHIP_ACCEPT_BATCH_SIZE, rule: edgeAutoAcceptRuleOf() })],
  });
  return batchEdgeIds.length + (await acceptProposedRelationships({ graphReadModel, graphRepository, unitOfWork, boxScope }));
}
