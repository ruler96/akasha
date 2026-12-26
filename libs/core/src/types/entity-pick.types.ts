import type { Domain, Sensitivity } from '../contract';
import type { ResolvedEntity } from './graph-writes.types';

export type EntityScope = { boxId: number };

type EntityPlacement = { domain: Domain; sensitivity: Sensitivity };

export type EntityCandidate = ResolvedEntity & EntityPlacement;
