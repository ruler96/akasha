import { describe, expect, it } from 'vitest';
import { parse } from 'smol-toml';
import wranglerConfigText from '../wrangler.toml?raw';
import testConfigText from '../wrangler.test.toml?raw';
import e2eConfigText from '../e2e/wrangler.toml?raw';

const AI_BINDING_KEY = 'ai';

type Binding = { binding: string };

type WranglerEnvironment = {
  compatibility_flags: string[];
  vars: Record<string, string>;
  d1_databases: (Binding & { migrations_dir: string })[];
  kv_namespaces: Binding[];
  r2_buckets: (Binding & { bucket_name: string })[];
  durable_objects: { bindings: { name: string; class_name: string }[] };
  migrations: { tag: string; new_sqlite_classes?: string[] }[];
  containers: { class_name: string; image: string; instance_type: string; max_instances: number }[];
  ratelimits: { name: string; simple: { limit: number; period: number } }[];
  ai?: Binding;
};

type WranglerConfig = WranglerEnvironment & { env: { production: WranglerEnvironment } };

const serverDirectoryUrl = new URL('../', import.meta.url);
const e2eDirectoryUrl = new URL('../e2e/', import.meta.url);

function bindingContractOf({ environment, directoryUrl }: { environment: WranglerEnvironment; directoryUrl: URL }) {
  return {
    compatibilityFlags: [...environment.compatibility_flags].sort(),
    varNames: Object.keys(environment.vars).sort(),
    d1Databases: environment.d1_databases.map(({ binding, migrations_dir }) => ({
      binding,
      migrationsPath: new URL(migrations_dir, directoryUrl).pathname,
    })),
    kvNamespaces: environment.kv_namespaces.map(({ binding }) => ({ binding })),
    r2Buckets: environment.r2_buckets.map(({ binding, bucket_name }) => ({ binding, bucketName: bucket_name })),
    durableObjectBindings: environment.durable_objects.bindings,
    migrations: environment.migrations,
    containers: environment.containers.map(({ class_name, image, instance_type, max_instances }) => ({
      className: class_name,
      imagePath: new URL(image, directoryUrl).pathname,
      instanceType: instance_type,
      maxInstances: max_instances,
    })),
    rateLimits: environment.ratelimits.map(({ name, simple }) => ({ name, simple })),
  };
}

const local = parse(wranglerConfigText) as WranglerConfig;
const production = local.env.production;
const testCopy = parse(testConfigText) as WranglerEnvironment;
const e2eCopy = parse(e2eConfigText) as WranglerEnvironment;

describe('wrangler configs', () => {
  it('keep the test copy identical to production in every binding, except the ai binding', () => {
    expect(bindingContractOf({ environment: testCopy, directoryUrl: serverDirectoryUrl })).toEqual(
      bindingContractOf({ environment: production, directoryUrl: serverDirectoryUrl }),
    );
  });

  it('keep the e2e copy identical to production in every binding, except the ai binding', () => {
    expect(bindingContractOf({ environment: e2eCopy, directoryUrl: e2eDirectoryUrl })).toEqual(
      bindingContractOf({ environment: production, directoryUrl: serverDirectoryUrl }),
    );
  });

  it('keep the local template identical to the test copy, so tests run what local dev runs', () => {
    expect(bindingContractOf({ environment: testCopy, directoryUrl: serverDirectoryUrl })).toEqual(
      bindingContractOf({ environment: local, directoryUrl: serverDirectoryUrl }),
    );
  });

  it('bind the ai model only in production and local, never in the test and e2e copies', () => {
    expect(production).toHaveProperty(AI_BINDING_KEY);
    expect(local).toHaveProperty(AI_BINDING_KEY);
    expect(testCopy).not.toHaveProperty(AI_BINDING_KEY);
    expect(e2eCopy).not.toHaveProperty(AI_BINDING_KEY);
  });
});
