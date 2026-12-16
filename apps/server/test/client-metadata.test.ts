import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { authorizationUrl, generateVerifierPair, RESOURCE_ADDRESS } from './client';
import { CLIENT_METADATA_ADDRESS, CLIENT_METADATA_NAME } from './typesafe-fake';

describe('clients identified by a metadata document', () => {
  it('shows the consent page with the name from the document and its verified domain', async () => {
    const { challenge } = await generateVerifierPair();
    const response = await SELF.fetch(authorizationUrl({ clientId: CLIENT_METADATA_ADDRESS, challenge, resource: RESOURCE_ADDRESS }));
    const page = await response.text();
    expect(response.status).toBe(200);
    expect(page).toContain(CLIENT_METADATA_NAME);
    expect(page).toContain('Verified domain');
    expect(page).toContain('claude.example.com');
  });
});
