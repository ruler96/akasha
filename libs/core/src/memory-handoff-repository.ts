import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';
import type { HandoffListRecord, HandoffPickupRecord, HandoffRecord, HandoffRepository, NewHandoff } from './handoff-repository';
import { memoryWriteOperationOf, type WriteOperation } from './unit-of-work';

export type MemoryHandoff = NewHandoff & { id: number; closedAt: string | null; boxSlug: string; pickups: HandoffPickupRecord[] };

export type MemoryHandoffRepository = HandoffRepository & { handoffs: MemoryHandoff[] };

type HandoffState = { handoffs: MemoryHandoff[]; lastHandoffId: number };

const UNRESTRICTED_GRANTS_ONLY_MESSAGE = 'The memory handoff repository models unrestricted grants only';

function isVisible({ scope, handoff }: { scope: GrantScope; handoff: { domain: Domain; sensitivity: Sensitivity } }): boolean {
  if (scope.allowedBoxes !== null) throw new Error(UNRESTRICTED_GRANTS_ONLY_MESSAGE);
  return (
    domainsAllowedFor({ role: scope.role }).includes(handoff.domain) &&
    sensitivitiesAllowedFor({ role: scope.role }).includes(handoff.sensitivity)
  );
}

function isOpenAndVisible({ scope, handoff, since }: { scope: GrantScope; handoff: MemoryHandoff; since: string }): boolean {
  return handoff.closedAt === null && handoff.createdAt > since && isVisible({ scope, handoff });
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

export function memoryHandoffRepository({ boxSlugOf }: { boxSlugOf: (boxId: number) => string }): MemoryHandoffRepository {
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
      state.handoffs.push({ ...handoff, id, closedAt: null, boxSlug: boxSlugOf(handoff.boxId), pickups: [] });
      return id;
    },
    visibleHandoffs: async ({ scope, beforeId, limit, since }) =>
      state.handoffs
        .filter((handoff) => handoff.id < beforeId && isOpenAndVisible({ scope, handoff, since }))
        .sort((first, second) => second.id - first.id)
        .slice(0, limit)
        .map((handoff): HandoffListRecord => ({ ...recordOf({ handoff }), pickupCount: handoff.pickups.length })),
    visibleHandoff: async ({ scope, handoffId, since }) => {
      const handoff = state.handoffs.find((candidate) => candidate.id === handoffId);
      if (handoff === undefined || !isOpenAndVisible({ scope, handoff, since })) return null;
      return recordOf({ handoff });
    },
    openHandoffCount: async ({ scope, since }) => state.handoffs.filter((handoff) => isOpenAndVisible({ scope, handoff, since })).length,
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
    closeOperation: ({ scope, handoffId, at }) =>
      operationOf({
        apply: () => {
          state.handoffs = state.handoffs.map((handoff) =>
            handoff.id === handoffId && handoff.closedAt === null && isVisible({ scope, handoff }) ? { ...handoff, closedAt: at } : handoff,
          );
        },
      }),
  };
}
