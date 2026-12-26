import type { ChunkKind } from '../constants';

declare const stateRuleBrand: unique symbol;

type StateRule<Kind extends string> = { readonly [stateRuleBrand]: Kind };

export type VisibleOriginPolicy = StateRule<'visibleOrigin'> & { ignoredKinds: ChunkKind[]; hidesInjectionSignalled: boolean };
