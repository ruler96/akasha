import type { HandoffRepository } from '../handoff-repository-port';
import type { HandoffPickupRecord, NewHandoff } from './handoff-repository.types';

export type MemoryHandoff = NewHandoff & { id: number; closedAt: string | null; boxSlug: string; pickups: HandoffPickupRecord[] };

export type MemoryHandoffRepository = HandoffRepository & { handoffs: MemoryHandoff[] };

export type HandoffState = { handoffs: MemoryHandoff[]; lastHandoffId: number };
