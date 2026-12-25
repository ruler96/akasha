import type { BoxRecord } from './boxes';
import type { GrantScope } from './types/boxes.types';
import { isRowInScope } from './memory-box-visibility';
import type { HandoffRepository } from './handoff-repository-port';
import type { HandoffListRecord, HandoffPickupRecord, HandoffRecord, NewHandoff } from './types/handoff-repository.types';
import { memoryWriteOperationOf } from './unit-of-work';
import type { WriteOperation } from './types/unit-of-work.types';

type MemoryHandoff = NewHandoff & { id: number; closedAt: string | null; boxSlug: string; pickups: HandoffPickupRecord[] };

export type MemoryHandoffRepository = HandoffRepository & { handoffs: MemoryHandoff[] };

type HandoffState = { handoffs: MemoryHandoff[]; lastHandoffId: number };

function isOpenAndVisible({
  scope,
  handoff,
  since,
  boxes,
}: {
  scope: GrantScope;
  handoff: MemoryHandoff;
  since: string;
  boxes: BoxRecord[];
}): boolean {
  return handoff.closedAt === null && handoff.createdAt > since && isRowInScope({ scope, row: handoff, boxes });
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
    visibleHandoffs: async ({ scope, beforeId, limit, since }) =>
      state.handoffs
        .filter((handoff) => handoff.id < beforeId && isOpenAndVisible({ scope, handoff, since, boxes }))
        .sort((first, second) => second.id - first.id)
        .slice(0, limit)
        .map((handoff): HandoffListRecord => ({ ...recordOf({ handoff }), pickupCount: handoff.pickups.length })),
    visibleHandoff: async ({ scope, handoffId, since }) => {
      const handoff = state.handoffs.find((candidate) => candidate.id === handoffId);
      if (handoff === undefined || !isOpenAndVisible({ scope, handoff, since, boxes })) return null;
      return recordOf({ handoff });
    },
    openHandoffCount: async ({ scope, since }) =>
      state.handoffs.filter((handoff) => isOpenAndVisible({ scope, handoff, since, boxes })).length,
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
    closedHandoffVisible: async ({ scope, handoffId }) => {
      const handoff = state.handoffs.find((candidate) => candidate.id === handoffId);
      return handoff !== undefined && handoff.closedAt !== null && isRowInScope({ scope, row: handoff, boxes });
    },
    discardHandoff: async ({ handoffId }) => {
      state.handoffs = state.handoffs.filter((handoff) => handoff.id !== handoffId);
    },
    closeOperation: ({ scope, handoffId, at }) =>
      operationOf({
        apply: () => {
          state.handoffs = state.handoffs.map((handoff) =>
            handoff.id === handoffId && handoff.closedAt === null && isRowInScope({ scope, row: handoff, boxes })
              ? { ...handoff, closedAt: at }
              : handoff,
          );
        },
      }),
  };
}
