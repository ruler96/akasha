import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
const ROUTING_MODULE = '../src/brain-routing.ts';
const BRAIN_STUB_MODULE = '../src/adapters/object-stubs-adapter.ts';
const ENVIRONMENT_DECLARATION = '../src/adapters/env.d.ts';
const BRAIN_BINDING = /\bBRAIN\b|\bBindingName\.Brain\b/;
const ENVIRONMENT_MODULE = '../src/adapters/environment.ts';
const SERVER_ENVIRONMENT_TYPE_MODULE = '../src/types/server-environment.types.ts';
const BRAIN_BINDING_READ = /\.brainBinding\(\)/;
const MEDIA_BUCKET = /\.MEDIA\b/;
const BLOB_STORE_MODULE = '../src/adapters/media-blob-store.ts';
const HANDOFF_BLOB_STORE_MODULE = '../src/adapters/handoff-attachment-blobs.ts';
const OBJECT_ID_FACTORIES = /\b(idFromName|idFromString|newUniqueId|getByName|getExisting)\b/;
const NAMESPACE_TYPE = /\bDurableObjectNamespace\b/;
const REMOVED_SECRET = /OWNER_SECRET/;
const ACCOUNT_CAPABILITY_CONSTRUCTION = /new AccountCapability\b/;
const SERVER_STORES_MODULE = '../src/adapters/server-stores.ts';
const ACCOUNT_CAPABILITY_FACTORY = /\baccountCapabilityOf\b/;
const ACCOUNT_RESOURCES = /\b(DIRECTORY|OAUTH_KV|OAUTH_PROVIDER|getOAuthApi|OAuthHelpers)\b/;
const BRAIN_SIDE_MODULES = [
  'write-tools',
  'read-tools',
  'owner-tools',
  'brain-core',
  'adapters/mcp/handler',
  'entities',
  'intake',
  'audit',
].map((name) => `../src/${name}.ts`);

function filesMatching({ pattern, allowed }: { pattern: RegExp; allowed: string[] }): string[] {
  return Object.entries(sources)
    .filter(([path, text]) => !allowed.includes(path) && pattern.test(text))
    .map(([path]) => path);
}

describe('static guard on the server source', () => {
  it('sees the source files', () => {
    expect(Object.keys(sources)).toContain(ROUTING_MODULE);
    expect(Object.keys(sources).length).toBeGreaterThan(10);
  });

  it('only the stub module reaches the BRAIN binding', () => {
    expect(
      filesMatching({
        pattern: BRAIN_BINDING,
        allowed: [BRAIN_STUB_MODULE, ENVIRONMENT_DECLARATION, ENVIRONMENT_MODULE, SERVER_ENVIRONMENT_TYPE_MODULE],
      }),
    ).toEqual([]);
  });

  it('only the blob store adapter reaches the MEDIA bucket', () => {
    expect(
      filesMatching({ pattern: MEDIA_BUCKET, allowed: [BLOB_STORE_MODULE, HANDOFF_BLOB_STORE_MODULE, ENVIRONMENT_DECLARATION] }),
    ).toEqual([]);
  });

  it('only the stub module turns an owner id into an object id', () => {
    expect(filesMatching({ pattern: OBJECT_ID_FACTORIES, allowed: [BRAIN_STUB_MODULE] })).toEqual([]);
  });

  it('only the stub module and the environment declaration name the namespace type', () => {
    expect(filesMatching({ pattern: NAMESPACE_TYPE, allowed: [BRAIN_STUB_MODULE, ENVIRONMENT_DECLARATION] })).toEqual([]);
  });

  it('the stub module is the one that does those things', () => {
    const stub = sources[BRAIN_STUB_MODULE];
    if (stub === undefined) throw new Error('Stub module missing');
    expect(BRAIN_BINDING_READ.test(stub)).toBe(true);
    expect(OBJECT_ID_FACTORIES.test(stub)).toBe(true);
  });

  it('only the routing module builds the account capability', () => {
    expect(filesMatching({ pattern: ACCOUNT_CAPABILITY_CONSTRUCTION, allowed: [SERVER_STORES_MODULE] })).toEqual([]);
    const routing = sources[ROUTING_MODULE];
    if (routing === undefined) throw new Error('Routing module missing');
    expect(ACCOUNT_CAPABILITY_FACTORY.test(routing)).toBe(true);
  });

  it('the tool and brain side modules never reach the directory, the OAuth store or the OAuth helpers', () => {
    BRAIN_SIDE_MODULES.forEach((path) => {
      const text = sources[path];
      if (text === undefined) throw new Error(`Module missing: ${path}`);
      expect(ACCOUNT_RESOURCES.test(text)).toBe(false);
    });
  });

  it('no module mentions the removed owner secret', () => {
    expect(filesMatching({ pattern: REMOVED_SECRET, allowed: [] })).toEqual([]);
  });
});
