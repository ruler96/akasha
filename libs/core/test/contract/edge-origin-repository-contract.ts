import { expect, it } from 'vitest';
import { Domain, RelationKind, Sensitivity } from '../../src/contract';
import type { EdgeOriginRepository } from '../../src/edge-origin-port';
import type { EdgeKey } from '../../src/types/edge-origin.types';
import { FactStatus, ReviewOrigin } from '../../src/graph-enums';
import type { GraphRepository } from '../../src/graph-repository-port';
import type { NewEdgeRequest } from '../../src/types/graph-repository.types';
import type { EntityReference } from '../../src/types/graph-writes.types';
import type { UnitOfWork } from '../../src/types/unit-of-work.types';

export type EdgeOriginRepositoryFixture = {
  repository: EdgeOriginRepository;
  graph: GraphRepository;
  unitOfWork: UnitOfWork;
  seedEndpoints: () => Promise<{ boxId: number; from: EntityReference; to: EntityReference }>;
  originCount: () => Promise<number>;
};

const CONTRACT_SOURCE_ID = 'source-contract';
const CONTRACT_MODEL = 'contract-model';
const VALID_FROM = '2026-12-20T10:00:00.000Z';
const CURRENT_PROMPT_VERSION = 'v3';
const OLDER_PROMPT_VERSION = 'v2';
const FIRST_WINDOW = { windowIndex: 0, windowSha256: 'a'.repeat(64), promptVersion: CURRENT_PROMPT_VERSION };
const SECOND_WINDOW = { windowIndex: 1, windowSha256: 'b'.repeat(64), promptVersion: CURRENT_PROMPT_VERSION };
const OLDER_FIRST_WINDOW = { ...FIRST_WINDOW, promptVersion: OLDER_PROMPT_VERSION };

function edgeRequestOf({ boxId, from, to }: { boxId: number; from: EntityReference; to: EntityReference }): NewEdgeRequest {
  return {
    from,
    to,
    relationship: { relation: RelationKind.Friend, label: null, validFrom: VALID_FROM, validTo: null, confidence: 1, evidence: 'contract' },
    originModel: CONTRACT_MODEL,
    sourceId: CONTRACT_SOURCE_ID,
    domain: Domain.Work,
    sensitivity: Sensitivity.Personal,
    boxId,
    status: FactStatus.Proposed,
  };
}

function edgeKeyOf({ from, to }: { from: EntityReference; to: EntityReference }): EdgeKey {
  return { from, to, relation: RelationKind.Friend, validFrom: VALID_FROM };
}

export function runEdgeOriginRepositoryContract({ createFixture }: { createFixture: () => Promise<EdgeOriginRepositoryFixture> }): void {
  it('drops the origins of the source written under an older prompt version', async () => {
    const { repository, graph, unitOfWork, seedEndpoints, originCount } = await createFixture();
    const { boxId, from, to } = await seedEndpoints();
    await unitOfWork.commit({
      operations: [
        graph.insertEdgeOperation({ ...edgeRequestOf({ boxId, from, to }), status: FactStatus.Accepted, reviewOrigin: ReviewOrigin.Owner }),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...OLDER_FIRST_WINDOW }),
      ],
    });
    await unitOfWork.commit({
      operations: [repository.retireOlderOriginsOperation({ sourceId: CONTRACT_SOURCE_ID, promptVersion: CURRENT_PROMPT_VERSION })],
    });
    expect(await originCount()).toBe(0);
  });

  it('keeps the origins already written under the current prompt version', async () => {
    const { repository, graph, unitOfWork, seedEndpoints, originCount } = await createFixture();
    const { boxId, from, to } = await seedEndpoints();
    await unitOfWork.commit({
      operations: [
        graph.insertEdgeOperation(edgeRequestOf({ boxId, from, to })),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...FIRST_WINDOW }),
      ],
    });
    await unitOfWork.commit({
      operations: [repository.retireOlderOriginsOperation({ sourceId: CONTRACT_SOURCE_ID, promptVersion: CURRENT_PROMPT_VERSION })],
    });
    expect(await originCount()).toBe(1);
  });

  it('replaces the older origin of the source with its new one, last in the unit of work', async () => {
    const { repository, graph, unitOfWork, seedEndpoints, originCount } = await createFixture();
    const { boxId, from, to } = await seedEndpoints();
    await unitOfWork.commit({
      operations: [
        graph.insertEdgeOperation(edgeRequestOf({ boxId, from, to })),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...OLDER_FIRST_WINDOW }),
      ],
    });
    await unitOfWork.commit({
      operations: [
        graph.insertEdgeOperation(edgeRequestOf({ boxId, from, to })),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...SECOND_WINDOW }),
        repository.retireOlderOriginsOperation({ sourceId: CONTRACT_SOURCE_ID, promptVersion: CURRENT_PROMPT_VERSION }),
      ],
    });
    expect(await originCount()).toBe(1);
  });

  it('records the origin of an edge written in the same unit of work', async () => {
    const { repository, graph, unitOfWork, seedEndpoints, originCount } = await createFixture();
    const { boxId, from, to } = await seedEndpoints();
    await unitOfWork.commit({
      operations: [
        graph.insertEdgeOperation(edgeRequestOf({ boxId, from, to })),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...FIRST_WINDOW }),
      ],
    });
    expect(await originCount()).toBe(1);
  });

  it('adds a second chunk origin to an existing edge', async () => {
    const { repository, graph, unitOfWork, seedEndpoints, originCount } = await createFixture();
    const { boxId, from, to } = await seedEndpoints();
    await unitOfWork.commit({
      operations: [
        graph.insertEdgeOperation(edgeRequestOf({ boxId, from, to })),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...FIRST_WINDOW }),
      ],
    });
    await unitOfWork.commit({
      operations: [repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...SECOND_WINDOW })],
    });
    expect(await originCount()).toBe(2);
  });

  it('ignores a duplicate origin of the same edge, source and window', async () => {
    const { repository, graph, unitOfWork, seedEndpoints, originCount } = await createFixture();
    const { boxId, from, to } = await seedEndpoints();
    await unitOfWork.commit({
      operations: [
        graph.insertEdgeOperation(edgeRequestOf({ boxId, from, to })),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...FIRST_WINDOW }),
      ],
    });
    await unitOfWork.commit({
      operations: [repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...FIRST_WINDOW })],
    });
    expect(await originCount()).toBe(1);
  });

  it('records an unjudged origin, with no window, once', async () => {
    const { repository, graph, unitOfWork, seedEndpoints, originCount } = await createFixture();
    const { boxId, from, to } = await seedEndpoints();
    const unjudged = { windowIndex: null, windowSha256: null, promptVersion: null };
    await unitOfWork.commit({
      operations: [
        graph.insertEdgeOperation(edgeRequestOf({ boxId, from, to })),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...unjudged }),
      ],
    });
    await unitOfWork.commit({
      operations: [repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...unjudged })],
    });
    expect(await originCount()).toBe(1);
  });

  it('replaces the unjudged origin of an edge with its first judged origin', async () => {
    const { repository, graph, unitOfWork, seedEndpoints, originCount } = await createFixture();
    const { boxId, from, to } = await seedEndpoints();
    const unjudged = { windowIndex: null, windowSha256: null, promptVersion: null };
    await unitOfWork.commit({
      operations: [
        graph.insertEdgeOperation(edgeRequestOf({ boxId, from, to })),
        repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...unjudged }),
      ],
    });
    await unitOfWork.commit({
      operations: [repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...FIRST_WINDOW })],
    });
    expect(await originCount()).toBe(1);
  });

  it('records no origin when the edge it names does not exist', async () => {
    const { repository, unitOfWork, seedEndpoints, originCount } = await createFixture();
    const { from, to } = await seedEndpoints();
    await unitOfWork.commit({
      operations: [repository.originOperation({ edgeKey: edgeKeyOf({ from, to }), sourceId: CONTRACT_SOURCE_ID, ...FIRST_WINDOW })],
    });
    expect(await originCount()).toBe(0);
  });
}
