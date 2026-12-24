import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import type { WriteOperation } from './unit-of-work';

export const HANDOFF_INSERT_MISSING_MESSAGE = 'Handoff insert returned no row';
export const HANDOFF_COUNT_MISSING_MESSAGE = 'Counting the open handoffs returned no row';

export type HandoffRecord = {
  id: number;
  title: string;
  goal: string;
  currentState: string;
  decisions: string;
  nextSteps: string;
  openQuestions: string;
  sourceIds: string;
  model: string;
  targetHint: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  injectionSuspected: number;
  createdAt: string;
  boxSlug: string;
};

export type HandoffListRecord = HandoffRecord & { pickupCount: number };

export type HandoffPickupRecord = { model: string; pickedUpAt: string };

export type NewHandoff = {
  title: string;
  goal: string;
  currentState: string;
  decisions: string;
  nextSteps: string;
  openQuestions: string;
  sourceIds: string;
  model: string;
  targetHint: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  injectionSuspected: number;
  createdAt: string;
};

export type HandoffRepository = {
  supersedeOpenHandoffs({ boxId, title, at }: { boxId: number; title: string; at: string }): Promise<void>;
  insertHandoff({ handoff }: { handoff: NewHandoff }): Promise<number>;
  visibleHandoffs({
    scope,
    beforeId,
    limit,
    since,
  }: {
    scope: GrantScope;
    beforeId: number;
    limit: number;
    since: string;
  }): Promise<HandoffListRecord[]>;
  visibleHandoff({ scope, handoffId, since }: { scope: GrantScope; handoffId: number; since: string }): Promise<HandoffRecord | null>;
  openHandoffCount({ scope, since }: { scope: GrantScope; since: string }): Promise<number>;
  recordPickupOperation({ handoffId, model, at, keep }: { handoffId: number; model: string; at: string; keep: number }): WriteOperation;
  pickups({ handoffId }: { handoffId: number }): Promise<HandoffPickupRecord[]>;
  closeOperation({ scope, handoffId, at }: { scope: GrantScope; handoffId: number; at: string }): WriteOperation;
  discardHandoff({ handoffId }: { handoffId: number }): Promise<void>;
  closedHandoffVisible({ scope, handoffId }: { scope: GrantScope; handoffId: number }): Promise<boolean>;
};
