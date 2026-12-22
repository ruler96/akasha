import {
  completeQueueStatement,
  correctFactStatements,
  forgetSourceStatements,
  insertEdgeStatement,
  linkIdentityStatement,
  mergeEntitiesStatements,
  proposedFactsStatements,
  reviewEdgeStatement,
  reviewFactStatement,
  type GraphRepository,
} from '@akasha/core';
import { sqlWriteOperation } from './unit-of-work';

export function sqlGraphRepository(): GraphRepository {
  return {
    mergeEntitiesOperation: (request) => sqlWriteOperation({ statements: mergeEntitiesStatements(request) }),
    correctFactOperation: (request) => sqlWriteOperation({ statements: correctFactStatements(request) }),
    forgetSourceOperation: (request) => sqlWriteOperation({ statements: forgetSourceStatements(request) }),
    reviewFactOperation: (request) => sqlWriteOperation({ statements: [reviewFactStatement(request)] }),
    reviewEdgeOperation: (request) => sqlWriteOperation({ statements: [reviewEdgeStatement(request)] }),
    linkIdentityOperation: (request) => sqlWriteOperation({ statements: [linkIdentityStatement(request)] }),
    submitClassificationOperation: ({ sourceId, facts, entities, model, domain, sensitivity, boxId, edges }) =>
      sqlWriteOperation({
        statements: [
          ...proposedFactsStatements({ facts, entities, model, sourceId, domain, sensitivity, boxId }),
          ...edges.map((edge) => insertEdgeStatement(edge)),
          completeQueueStatement({ sourceId }),
        ],
      }),
  };
}
