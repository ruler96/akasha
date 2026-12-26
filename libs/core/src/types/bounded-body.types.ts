import type { BoundedBodyStatus } from '../bounded-body';

export type BoundedBody = { status: BoundedBodyStatus.Complete; text: string } | { status: BoundedBodyStatus.Oversized };
