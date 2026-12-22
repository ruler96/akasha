import type {
  correctFactStatements,
  forgetSourceStatements,
  insertEdgeStatement,
  linkIdentityStatement,
  mergeEntitiesStatements,
  proposedFactsStatements,
  reviewEdgeStatement,
  reviewFactStatement,
} from './graph-writes';
import type { WriteOperation } from './unit-of-work';

export type GraphRepository = {
  mergeEntitiesOperation(request: Parameters<typeof mergeEntitiesStatements>[0]): WriteOperation;
  correctFactOperation(request: Parameters<typeof correctFactStatements>[0]): WriteOperation;
  reviewFactOperation(request: Parameters<typeof reviewFactStatement>[0]): WriteOperation;
  reviewEdgeOperation(request: Parameters<typeof reviewEdgeStatement>[0]): WriteOperation;
  linkIdentityOperation(request: Parameters<typeof linkIdentityStatement>[0]): WriteOperation;
  forgetSourceOperation(request: Parameters<typeof forgetSourceStatements>[0]): WriteOperation;
  submitClassificationOperation(request: SubmitClassificationRequest): WriteOperation;
};

export type SubmitClassificationRequest = {
  sourceId: string;
  facts: Parameters<typeof proposedFactsStatements>[0]['facts'];
  entities: Parameters<typeof proposedFactsStatements>[0]['entities'];
  model: string;
  domain: Parameters<typeof proposedFactsStatements>[0]['domain'];
  sensitivity: Parameters<typeof proposedFactsStatements>[0]['sensitivity'];
  boxId: number;
  edges: Parameters<typeof insertEdgeStatement>[0][];
};
