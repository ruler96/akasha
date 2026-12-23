import { Domain, Sensitivity } from '../src/contract';
import { runEdgeOriginRepositoryContract } from './contract/edge-origin-repository-contract';
import { memoryEdgeOriginRepository } from '../src/memory-edge-origin-repository';
import { emptyMemoryGraphState, memoryGraphRepository } from '../src/memory-graph-repository';
import { memoryUnitOfWork } from '../src/unit-of-work';

const CONTRACT_BOX_ID = 1;
const CONTRACT_SOURCE_ID = 'source-contract';

runEdgeOriginRepositoryContract({
  createFixture: async () => {
    const state = emptyMemoryGraphState();
    return {
      repository: memoryEdgeOriginRepository({ state }),
      graph: memoryGraphRepository({ state }),
      unitOfWork: memoryUnitOfWork(),
      seedEndpoints: async () => {
        state.entities.push(
          {
            id: 1,
            canonicalName: 'Ana',
            boxId: CONTRACT_BOX_ID,
            domain: Domain.Work,
            sensitivity: Sensitivity.Personal,
            originSourceId: CONTRACT_SOURCE_ID,
          },
          {
            id: 2,
            canonicalName: 'Bruno',
            boxId: CONTRACT_BOX_ID,
            domain: Domain.Work,
            sensitivity: Sensitivity.Personal,
            originSourceId: CONTRACT_SOURCE_ID,
          },
        );
        return { boxId: CONTRACT_BOX_ID, from: { entityId: 1 }, to: { entityId: 2 } };
      },
      originCount: async () => state.edgeOrigins.length,
    };
  },
});
