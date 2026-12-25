import type { HandoffRecord, HandoffListRecord, HandoffPickupRecord, NewHandoff } from './types/handoff-repository.types';
import type { GrantScope } from './types/boxes.types';

import type { WriteOperation } from './types/unit-of-work.types';

export const HANDOFF_INSERT_MISSING_MESSAGE = 'Handoff insert returned no row';
export const HANDOFF_COUNT_MISSING_MESSAGE = 'Counting the open handoffs returned no row';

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
