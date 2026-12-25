import { describe, expect, it } from 'vitest';
import { systemPasskeyLibraryOf } from '../../src/adapters/passkey-library-adapter';

describe('passkey library adapter', () => {
  it('sets the relying party id to the host of the public origin for registration and authentication options', async () => {
    const library = systemPasskeyLibraryOf();
    const registration = await library.registrationOptionsOf({
      publicOrigin: 'https://example.test',
      ownerId: 'owner-1',
      displayName: 'Maria',
    });
    const authentication = await library.authenticationOptionsOf({ publicOrigin: 'https://example.test' });
    expect(registration).toMatchObject({ rp: { id: 'example.test' } });
    expect(authentication).toMatchObject({ rpId: 'example.test' });
  });
});
