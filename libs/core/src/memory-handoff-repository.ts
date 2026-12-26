import type { MemoryHandoff, MemoryHandoffRepository } from './types/memory-handoff-repository.types';
import type { BoxRecord } from './types/boxes.types';
import type { BoxScope } from './types/boxes.types';
import { isRowInBoxScope } from './memory-box-visibility';

import type { HandoffListRecord, HandoffRecord } from './types/handoff-repository.types';
import { memoryWriteOperationOf } from './unit-of-work';
import type { WriteOperation } from './types/unit-of-work.types';
import type { HandoffState } from './types/memory-handoff-repository.types';

function isOpenAndVisible({
  boxScope,
  handoff,
  since,
  boxes,
}: {
  boxScope: BoxScope;
  handoff: MemoryHandoff;
  since: string;
  boxes: BoxRecord[];
}): boolean {
  return handoff.closedAt === null && handoff.createdAt > since && isRowInBoxScope({ boxScope, row: handoff, boxes });
}

function slugOf({ boxes, boxId }: { boxes: BoxRecord[]; boxId: number }): string {
  const box = boxes.find((candidate) => candidate.id === boxId);
  if (box === undefined) throw new Error(`Box does not exist: ${boxId}`);
  return box.slug;
}

function recordOf({ handoff }: { handoff: MemoryHandoff }): HandoffRecord {
  return {
    id: handoff.id,
    title: handoff.title,
    goal: handoff.goal,
    currentState: handoff.currentState,
    decisions: handoff.decisions,
    nextSteps: handoff.nextSteps,
    openQuestions: handoff.openQuestions,
    sourceIds: handoff.sourceIds,
    model: handoff.model,
    targetHint: handoff.targetHint,
    domain: handoff.domain,
    sensitivity: handoff.sensitivity,
    boxId: handoff.boxId,
    injectionSuspected: handoff.injectionSuspected,
    createdAt: handoff.createdAt,
    boxSlug: handoff.boxSlug,
  };
}

export function memoryHandoffRepository({ boxes }: { boxes: BoxRecord[] }): MemoryHandoffRepository {
  const state: HandoffState = { handoffs: [], lastHandoffId: 0 };

  function operationOf({ apply }: { apply: () => void }): WriteOperation {
    let before: HandoffState = state;
    return memoryWriteOperationOf({
      apply: () => {
        before = {
          handoffs: state.handoffs.map((handoff) => ({ ...handoff, pickups: [...handoff.pickups] })),
          lastHandoffId: state.lastHandoffId,
        };
        apply();
      },
      revert: () => {
        state.handoffs = before.handoffs;
        state.lastHandoffId = before.lastHandoffId;
      },
    });
  }

  return {
    get handoffs() {
      return state.handoffs;
    },
    supersedeOpenHandoffs: async ({ boxId, title, at }) => {
      state.handoffs = state.handoffs.map((handoff) =>
        handoff.boxId === boxId && handoff.title === title && handoff.closedAt === null ? { ...handoff, closedAt: at } : handoff,
      );
    },
    insertHandoff: async ({ handoff }) => {
      state.lastHandoffId += 1;
      const id = state.lastHandoffId;
      state.handoffs.push({ ...handoff, id, closedAt: null, boxSlug: slugOf({ boxes, boxId: handoff.boxId }), pickups: [] });
      return id;
    },
    visibleHandoffs: async ({ boxScope, beforeId, limit, since }) =>
      state.handoffs
        .filter((handoff) => handoff.id < beforeId && isOpenAndVisible({ boxScope, handoff, since, boxes }))
        .sort((first, second) => second.id - first.id)
        .slice(0, limit)
        .map((handoff): HandoffListRecord => ({ ...recordOf({ handoff }), pickupCount: handoff.pickups.length })),
    visibleHandoff: async ({ boxScope, handoffId, since }) => {
      const handoff = state.handoffs.find((candidate) => candidate.id === handoffId);
      if (handoff === undefined || !isOpenAndVisible({ boxScope, handoff, since, boxes })) return null;
      return recordOf({ handoff });
    },
    openHandoffCount: async ({ boxScope, since }) =>
      state.handoffs.filter((handoff) => isOpenAndVisible({ boxScope, handoff, since, boxes })).length,
    recordPickupOperation: ({ handoffId, model, at, keep }) =>
      operationOf({
        apply: () => {
          state.handoffs = state.handoffs.map((handoff) =>
            handoff.id === handoffId ? { ...handoff, pickups: [...handoff.pickups, { model, pickedUpAt: at }].slice(-keep) } : handoff,
          );
        },
      }),
    pickups: async ({ handoffId }) => {
      const handoff = state.handoffs.find((candidate) => candidate.id === handoffId);
      if (handoff === undefined) return [];
      return handoff.pickups;
    },
    closedHandoffVisible: async ({ boxScope, handoffId }) => {
      const handoff = state.handoffs.find((candidate) => candidate.id === handoffId);
      return handoff !== undefined && handoff.closedAt !== null && isRowInBoxScope({ boxScope, row: handoff, boxes });
    },
    discardHandoff: async ({ handoffId }) => {
      state.handoffs = state.handoffs.filter((handoff) => handoff.id !== handoffId);
    },
    closeOperation: ({ boxScope, handoffId, at }) =>
      operationOf({
        apply: () => {
          state.handoffs = state.handoffs.map((handoff) =>
            handoff.id === handoffId && handoff.closedAt === null && isRowInBoxScope({ boxScope, row: handoff, boxes })
              ? { ...handoff, closedAt: at }
              : handoff,
          );
        },
      }),
  };
}
