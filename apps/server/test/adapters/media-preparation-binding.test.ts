import { preparationInstanceNameOf } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { MEDIA_PREPARATION_UNAVAILABLE_REASON } from '../../src/constants';
import { mediaPreparationPortOf, unavailablePreparationOf } from '../../src/adapters/media-preparation-adapter';

describe('mediaPreparationPortOf', () => {
  it('binds an unavailable port when no preparer is bound, and every operation refuses with the reason', async () => {
    const port = mediaPreparationPortOf({ namespace: undefined, instanceNameOf: preparationInstanceNameOf });
    expect(port.isAvailable).toBe(false);
    await expect(port.cleanup({ instance: { ownerId: 'owner', sha256: 'a'.repeat(64) } })).rejects.toThrow(
      MEDIA_PREPARATION_UNAVAILABLE_REASON,
    );
  });

  it('binds an available port to the bound preparer', () => {
    expect(
      mediaPreparationPortOf({
        namespace: {} as Cloudflare.Env['MEDIA_PREPARER'],
        instanceNameOf: preparationInstanceNameOf,
      }).isAvailable,
    ).toBe(true);
  });

  it('keeps the unavailable port unavailable on its own', () => {
    expect(unavailablePreparationOf().isAvailable).toBe(false);
  });
});
