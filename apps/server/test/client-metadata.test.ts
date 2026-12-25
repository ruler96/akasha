import { describe, expect, it } from 'vitest';
import { authorizationUrl, fetchFromNewAddress, generateVerifierPair, RESOURCE_ADDRESS } from './client';
import { CLIENT_METADATA_ADDRESS, CLIENT_METADATA_NAME } from './adapters/typesafe-fake';

describe('clients identified by a metadata document', () => {
  it('shows the consent page with the name from the document and no verified-domain claim', async () => {
    const { challenge } = await generateVerifierPair();
    const response = await fetchFromNewAddress({
      url: authorizationUrl({ clientId: CLIENT_METADATA_ADDRESS, challenge, resource: RESOURCE_ADDRESS }),
    });
    const page = await response.text();
    expect(response.status).toBe(200);
    expect(page).toContain(CLIENT_METADATA_NAME);
    expect(page).not.toContain('Verified domain');
    expect(page).toContain('Returns to <strong class="redirect-host">127.0.0.1</strong>');
  });
});
