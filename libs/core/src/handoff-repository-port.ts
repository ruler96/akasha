import type { HandoffRecord, HandoffListRecord, HandoffPickupRecord, NewHandoff } from './types/handoff-repository.types';
import type { BoxScope } from './types/boxes.types';
import type { WriteOperation } from './types/unit-of-work.types';

export type HandoffRepository = {
  supersedeOpenHandoffs({ boxId, title, at }: { boxId: number; title: string; at: string }): Promise<void>;
  insertHandoff({ handoff }: { handoff: NewHandoff }): Promise<number>;
  visibleHandoffs({
    boxScope,
    beforeId,
    limit,
    since,
  }: {
    boxScope: BoxScope;
    beforeId: number;
    limit: number;
    since: string;
  }): Promise<HandoffListRecord[]>;
  visibleHandoff({ boxScope, handoffId, since }: { boxScope: BoxScope; handoffId: number; since: string }): Promise<HandoffRecord | null>;
  openHandoffCount({ boxScope, since }: { boxScope: BoxScope; since: string }): Promise<number>;
  recordPickupOperation({ handoffId, model, at, keep }: { handoffId: number; model: string; at: string; keep: number }): WriteOperation;
  pickups({ handoffId }: { handoffId: number }): Promise<HandoffPickupRecord[]>;
  closeOperation({ boxScope, handoffId, at }: { boxScope: BoxScope; handoffId: number; at: string }): WriteOperation;
  discardHandoff({ handoffId }: { handoffId: number }): Promise<void>;
  closedHandoffVisible({ boxScope, handoffId }: { boxScope: BoxScope; handoffId: number }): Promise<boolean>;
};
