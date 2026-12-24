import type { EdgeOriginRepository, GraphRepository, NewEdgeRequest, WriteOperation } from '@akasha/core';

export function unjudgedEdgeOperationsOf({
  graphRepository,
  edgeOriginRepository,
  request,
}: {
  graphRepository: GraphRepository;
  edgeOriginRepository: EdgeOriginRepository;
  request: NewEdgeRequest;
}): WriteOperation[] {
  return [
    graphRepository.insertEdgeOperation(request),
    edgeOriginRepository.originOperation({
      edgeKey: { from: request.from, to: request.to, relation: request.relationship.relation, validFrom: request.relationship.validFrom },
      sourceId: request.sourceId,
      windowIndex: null,
      windowSha256: null,
      promptVersion: null,
    }),
  ];
}

export function chunkEdgeOperationsOf({
  graphRepository,
  edgeOriginRepository,
  request,
  windowIndex,
  windowSha256,
  promptVersion,
}: {
  graphRepository: GraphRepository;
  edgeOriginRepository: EdgeOriginRepository;
  request: NewEdgeRequest;
  windowIndex: number;
  windowSha256: string;
  promptVersion: string;
}): WriteOperation[] {
  return [
    graphRepository.insertEdgeOperation(request),
    edgeOriginRepository.originOperation({
      edgeKey: { from: request.from, to: request.to, relation: request.relationship.relation, validFrom: request.relationship.validFrom },
      sourceId: request.sourceId,
      windowIndex,
      windowSha256,
      promptVersion,
    }),
  ];
}
