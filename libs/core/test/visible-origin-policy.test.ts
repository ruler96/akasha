import { describe, expect, it } from 'vitest';
import { ChunkKind } from '../src/constants';
import { visibleOriginPolicyOf } from '../src/graph-state-rules';
import type { VisibleOriginPolicy } from '../src/types/graph-state-rules.types';

describe('the visible origin policy is produced only by its core function', () => {
  it('refuses a visible origin policy built by hand that hides nothing', () => {
    // @ts-expect-error a policy without the core brand does not compile
    const handBuilt: VisibleOriginPolicy = { ignoredKinds: [], hidesInjectionSignalled: false };
    expect(handBuilt.hidesInjectionSignalled).toBe(false);
  });

  it('hides injection signalled origins only when the owner ignores manipulation attempts', () => {
    expect(visibleOriginPolicyOf({ ignoredChunkKinds: [ChunkKind.ManipulationAttempt] })).toMatchObject({
      ignoredKinds: [ChunkKind.ManipulationAttempt],
      hidesInjectionSignalled: true,
    });
  });

  it('keeps injection signalled origins when the owner does not ignore manipulation attempts', () => {
    expect(visibleOriginPolicyOf({ ignoredChunkKinds: [ChunkKind.Code] })).toMatchObject({
      ignoredKinds: [ChunkKind.Code],
      hidesInjectionSignalled: false,
    });
  });
});
