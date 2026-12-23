import { type GraphRepository } from '@akasha/core';
import {
  completeQueueStatement,
  correctFactStatements,
  forgetSourceStatements,
  informedCommitmentStatement,
  informedDateStatement,
  insertEdgeStatement,
  proposedFactsStatements,
} from './graph-statements';
import { linkIdentityStatements } from './entity-merge-statements';
import { acceptAutomaticallyStatement, reviewEdgeStatement, reviewFactStatement } from './graph-statements';
import { sqlWriteOperation } from './unit-of-work';

export function sqlGraphRepository(): GraphRepository {
  return {
    correctFactOperation: (request) => sqlWriteOperation({ statements: correctFactStatements(request) }),
    forgetSourceOperation: (request) => sqlWriteOperation({ statements: forgetSourceStatements(request) }),
    reviewFactOperation: (request) => sqlWriteOperation({ statements: [reviewFactStatement(request)] }),
    reviewEdgeOperation: (request) => sqlWriteOperation({ statements: [reviewEdgeStatement(request)] }),
    acceptAutomaticallyOperation: (request) => sqlWriteOperation({ statements: [acceptAutomaticallyStatement(request)] }),
    linkIdentityOperation: (request) => sqlWriteOperation({ statements: linkIdentityStatements(request) }),
    submitClassificationOperation: ({ sourceId, facts, entities, model, domain, sensitivity, boxId, edges }) =>
      sqlWriteOperation({
        statements: [
          ...proposedFactsStatements({ facts, entities, model, sourceId, domain, sensitivity, boxId }),
          ...edges.map((edge) => insertEdgeStatement(edge)),
          completeQueueStatement({ sourceId }),
        ],
      }),
    proposedFactsOperation: (request) => sqlWriteOperation({ statements: proposedFactsStatements(request) }),
    insertEdgeOperation: (request) => sqlWriteOperation({ statements: [insertEdgeStatement(request)] }),
    informedDateOperation: (request) => sqlWriteOperation({ statements: [informedDateStatement(request)] }),
    informedCommitmentOperation: (request) => sqlWriteOperation({ statements: [informedCommitmentStatement(request)] }),
    completeQueueOperation: (request) => sqlWriteOperation({ statements: [completeQueueStatement(request)] }),
  };
}
