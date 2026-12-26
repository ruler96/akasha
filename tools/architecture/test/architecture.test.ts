import { execFileSync } from 'node:child_process';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { SymlinkPolicy } from '../../../libs/core/src/file-system';
import { coreSqlViolationsOf, sqlInventoryTableOf, storagePrLabelOf } from '../src/sql-inventory';
import {
  RATCHET_STALE_MESSAGE,
  ratchetEntriesOf,
  compositionRootsOf,
  adapterDirectoriesOf,
  adapterImportDirectionViolationsOf,
  adapterClassificationViolationsOf,
  adapterContractImportViolationsOf,
  adapterCoreImportViolationsOf,
  adapterDependencyViolationsOf,
  adapterPackageBodyViolationsOf,
  constantNamesOf,
  adapterPackageImportViolationsOf,
  cloudflareImportViolationsOf,
  infraRoleViolationsOf,
  toolingInfraViolationsOf,
  durableObjectClassNamesOf,
  durableObjectNeutralityViolationsOf,
  adapterFileViolationsOf,
  helperImportViolationsOf,
  adapterPlacementViolationsOf,
  adapterPortViolationsOf,
  castViolationsOf,
  checkRepository,
  environmentViolationsOf,
  fallbackViolationsOf,
  forbiddenApiViolationsOf,
  hostRegistryViolationsOf,
  hostViolationsOf,
  vendorHostViolationsOf,
  handoffAttachmentIsolationViolationsOf,
  deepImportViolationsOf,
  typesSpecifiersOf,
  importViolationsOf,
  statementImportViolationsOf,
  manifestViolationsOf,
  mcpSdkIsolationViolationsOf,
  networkViolationsOf,
  patchViolationsOf,
  graphEdgeReadViolationsOf,
  packageRoleViolationsOf,
  portNamesOf,
  portShadowViolationsOf,
  adapterFolderImportViolationsOf,
  adapterBarrelImportViolationsOf,
  barrelOriginsOf,
  processorImportViolationsOf,
  localeViolationsOf,
  userTextViolationsOf,
  databaseAccessViolationsOf,
  noSqlInCoreViolationsOf,
  adapterTransitionViolationsOf,
  adapterPolicyViolationsOf,
  contractSuiteViolationsOf,
  rootContentViolationsOf,
  rootReexportViolationsOf,
  workerEntryLogicViolationsOf,
  productionTestImportViolationsOf,
  promptFileViolationsOf,
  typeFileViolationsOf,
  httpStatusConstantViolationsOf,
  localTypeFileViolationsOf,
  duplicatedTypeNameKeysOf,
  duplicateTypeNameViolationsOf,
  Rule,
  runtimeDependencyViolationsOf,
  sourceFilesOf,
  sqlNowViolationsOf,
  systemDefaultViolationsOf,
  testSupportViolationsOf,
  vendorNameViolationsOf,
  ratchetOwnerOf,
  vendorVocabularyViolationsOf,
  localToolVocabularyViolationsOf,
} from '../src/rules';
import type { Report, Violation } from '../src/types/rules.types';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const fileSystem = nodeFileSystemOf();

async function repositoryTextOf({ path }: { path: string }): Promise<string> {
  return fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
}
const ALLOW_LIST_PATH = join(REPOSITORY_ROOT, 'tools/architecture/allow-list.json');
const ADR_DIRECTORY = join(REPOSITORY_ROOT, 'docs/adr');
const ADAPTER_DIRECTORIES = ['apps/server', 'apps/media-container', 'tools/cli', 'tools/benchmark', 'tools/recall-eval', 'libs/jev-client'];
const MAIN_BRANCH = 'main';
const MERGE_HEAD_REF = 'MERGE_HEAD';
const ALLOW_LIST_RELATIVE_PATH = 'tools/architecture/allow-list.json';
const RATCHET_RELATIVE_PATH = 'tools/architecture/architecture-ratchet.json';
const RATCHET_PATH = join(REPOSITORY_ROOT, RATCHET_RELATIVE_PATH);
const ADR_RELATIVE_DIRECTORY = 'docs/adr';
const REPOSITORY_CHECK_TIMEOUT_MILLISECONDS = 120_000;

type AllowEntry = { file: string; rule: string; detail: string; area: string; adr: string };
type RatchetEntryFile = { file: string; rule: string; owner: string; count: number };

function keysOf({ violations }: { violations: Violation[] }): string[] {
  return violations.map(({ file, rule, detail }) => `${file} ${rule} ${detail}`);
}

const TEST_COMPOSITION_ROOTS = [
  'apps/server/src/index.ts',
  'apps/server/src/composition/server-stores.ts',
  'apps/server/e2e/worker.ts',
  'apps/server/e2e/run.ts',
  'apps/media-container/e2e/run.ts',
  'apps/media-container/e2e/tool-limits.ts',
  'apps/media-container/e2e/tool-limits-probe.ts',
  'tools/cli/src/main.ts',
  'tools/benchmark/src/estimate-cost.ts',
  'tools/benchmark/src/run-model-benchmark.ts',
  'tools/benchmark/src/run-chunk-kind-benchmark.ts',
  'tools/benchmark/src/run-verifier-benchmark.ts',
];
describe('deep import adapters only rule', () => {
  const ADAPTERS_SUBPATH = "import { x } from '@akasha/jev-client/adapters';";
  const SOURCE_SUBPATH = "import { z } from '@akasha/jev-client/src/z';";
  const TYPES_SPECIFIER = '@akasha/jev-client/types';

  it('allows the adapters subpath of a package from an adapters folder of a tool', () => {
    expect(deepImportViolationsOf({ file: 'tools/cli/src/adapters/planted.ts', text: ADAPTERS_SUBPATH, compositionRoots: [] })).toEqual([]);
  });

  it('allows a composition root to import a factory file of a package adapters subpath', () => {
    const text = "import { oauthClientOf } from '@akasha/client/adapters/oauth-client';";
    expect(
      deepImportViolationsOf({ file: 'tools/cli/src/cli-wiring.ts', text, compositionRoots: ['tools/cli/src/cli-wiring.ts'] }),
    ).toEqual([]);
  });

  it('flags a factory file of a package adapters subpath from tool business code', () => {
    const text = "import { oauthClientOf } from '@akasha/client/adapters/oauth-client';";
    expect(deepImportViolationsOf({ file: 'tools/cli/src/business.ts', text, compositionRoots: [] }).length).toBe(1);
  });

  it('flags the adapters subpath of a package from tool business code', () => {
    expect(deepImportViolationsOf({ file: 'tools/cli/src/business.ts', text: ADAPTERS_SUBPATH, compositionRoots: [] }).length).toBe(1);
  });

  it('flags a deep source import of a package from an app', () => {
    expect(deepImportViolationsOf({ file: 'apps/server/src/planted.ts', text: SOURCE_SUBPATH, compositionRoots: [] }).length).toBe(1);
  });

  it('flags the adapters subpath of a package from app business code', () => {
    expect(deepImportViolationsOf({ file: 'apps/server/src/planted.ts', text: ADAPTERS_SUBPATH, compositionRoots: [] }).length).toBe(1);
  });

  it('allows the adapters subpath of a package from a composition root', () => {
    expect(
      deepImportViolationsOf({
        file: 'apps/server/src/index.ts',
        text: ADAPTERS_SUBPATH,
        compositionRoots: ['apps/server/src/index.ts'],
      }),
    ).toEqual([]);
  });

  it('allows the adapters subpath of a package from the entry point of a tool', () => {
    expect(
      deepImportViolationsOf({
        file: 'tools/cli/src/main.ts',
        text: ADAPTERS_SUBPATH,
        compositionRoots: ['tools/cli/src/main.ts'],
      }),
    ).toEqual([]);
  });

  it('allows the adapters subpath of a package from the entry point of an app bundle', () => {
    expect(
      deepImportViolationsOf({
        file: 'apps/media-container/src/main.ts',
        text: ADAPTERS_SUBPATH,
        compositionRoots: ['apps/media-container/src/main.ts'],
      }),
    ).toEqual([]);
  });

  it('flags the adapters subpath of a package from a file that is not an entry point', () => {
    expect(
      deepImportViolationsOf({
        file: 'tools/cli/src/other.ts',
        text: ADAPTERS_SUBPATH,
        compositionRoots: ['tools/cli/src/main.ts'],
      }).length,
    ).toBe(1);
  });

  it('finds a bundler entry point that a source file passes to esbuild, relative to its package', () => {
    const manifests = [{ file: 'apps/media-container/package.json', text: JSON.stringify({ scripts: { build: 'esbuild src/main.ts' } }) }];
    const sourceFiles = [
      {
        file: 'apps/media-container/e2e/tool-limits.ts',
        text: "await execute('pnpm', ['exec', 'esbuild', 'e2e/tool-limits-probe.ts', '--bundle', '--outfile=dist/probe.mjs']);",
      },
    ];
    expect(compositionRootsOf({ manifests, wranglerConfigs: [], sourceFiles })).toEqual([
      'apps/media-container/e2e/tool-limits-probe.ts',
      'apps/media-container/src/main.ts',
    ]);
  });

  it('ignores a .ts path passed to a command that is not a bundler', () => {
    const sourceFiles = [{ file: 'apps/media-container/e2e/tool-limits.ts', text: "await execute('git', ['show', 'e2e/planted.ts']);" }];
    expect(compositionRootsOf({ manifests: [], wranglerConfigs: [], sourceFiles })).toEqual([]);
  });

  it('finds the entry points of an esbuild build call, a joined path relative to its source directory', () => {
    const manifests = [{ file: 'tools/cli/package.json', text: '{}' }];
    const sourceFiles = [
      {
        file: 'tools/cli/docker/run-matrix.ts',
        text: "build({ entryPoints: [join(DOCKER_DIRECTORY, 'scenarios.ts'), join(DOCKER_DIRECTORY, 'tcp-forwarder.ts')], bundle: true });",
      },
    ];
    expect(compositionRootsOf({ manifests, wranglerConfigs: [], sourceFiles })).toEqual([
      'tools/cli/docker/scenarios.ts',
      'tools/cli/docker/tcp-forwarder.ts',
    ]);
  });

  it('finds a string entry point of an esbuild build call relative to its package', () => {
    const manifests = [{ file: 'apps/planted/package.json', text: '{}' }];
    const sourceFiles = [{ file: 'apps/planted/build.ts', text: "build({ entryPoints: ['src/worker.ts'], bundle: true });" }];
    expect(compositionRootsOf({ manifests, wranglerConfigs: [], sourceFiles })).toEqual(['apps/planted/src/worker.ts']);
  });

  it('finds the setup files and global setup of a vitest config, relative to its directory', () => {
    const sourceFiles = [
      {
        file: 'tools/e2e/vitest.config.ts',
        text: "export default defineConfig({ test: { setupFiles: ['./src/e2e-ports.ts'], globalSetup: './src/global-setup.ts' } });",
      },
    ];
    expect(compositionRootsOf({ manifests: [], wranglerConfigs: [], sourceFiles })).toEqual([
      'tools/e2e/src/e2e-ports.ts',
      'tools/e2e/src/global-setup.ts',
    ]);
  });

  it('lets a vitest setup file import an adapter, and not a sibling that is not a root', () => {
    const sourceFiles = [{ file: 'tools/e2e/vitest.config.ts', text: "defineConfig({ test: { setupFiles: ['./src/e2e-ports.ts'] } });" }];
    const compositionRoots = compositionRootsOf({ manifests: [], wranglerConfigs: [], sourceFiles });
    const text = "import { wranglerDirectoryInspectionOf } from './adapters/wrangler-directory-inspection';";
    expect(adapterFolderImportViolationsOf({ file: 'tools/e2e/src/e2e-ports.ts', text, compositionRoots })).toEqual([]);
    expect(adapterFolderImportViolationsOf({ file: 'tools/e2e/src/server.ts', text, compositionRoots }).length).toBe(1);
  });

  it('ignores a property named entryPoints that is not an array of entries', () => {
    const manifests = [{ file: 'apps/planted/package.json', text: '{}' }];
    const sourceFiles = [{ file: 'apps/planted/build.ts', text: "configure({ entryPoints: planted, label: 'src/worker.ts' });" }];
    expect(compositionRootsOf({ manifests, wranglerConfigs: [], sourceFiles })).toEqual([]);
  });

  it('finds the entry points of a package from its scripts, bin and main, and of a wrangler config from its main', () => {
    const manifests = [
      {
        file: 'tools/cli/package.json',
        text: JSON.stringify({ bin: { akasha: './dist/akasha.js' }, scripts: { akasha: 'tsx src/main.ts' } }),
      },
      {
        file: 'apps/media-container/package.json',
        text: JSON.stringify({ scripts: { build: 'esbuild src/main.ts --bundle --outfile=dist/server.mjs' } }),
      },
      { file: 'apps/server/package.json', text: JSON.stringify({ scripts: { test: 'vitest run --config vitest.live.config.ts' } }) },
      { file: 'libs/planted/package.json', text: JSON.stringify({ main: 'src/adapters/planted-adapter.ts' }) },
    ];
    const wranglerConfigs = [{ file: 'apps/server/e2e/wrangler.toml', text: 'main = "./worker.ts"' }];
    expect(compositionRootsOf({ manifests, wranglerConfigs, sourceFiles: [] })).toEqual([
      'apps/media-container/src/main.ts',
      'apps/server/e2e/worker.ts',
      'tools/cli/src/main.ts',
    ]);
  });

  it('allows a type-only import of a types subpath that points into a types folder', () => {
    const text = "import type { X } from '@akasha/jev-client/types';";
    expect(
      deepImportViolationsOf({ file: 'apps/server/src/planted.ts', text, compositionRoots: [], typesSpecifiers: [TYPES_SPECIFIER] }),
    ).toEqual([]);
  });

  it('flags a value import of a types subpath', () => {
    const text = "import { X } from '@akasha/jev-client/types';";
    expect(
      deepImportViolationsOf({ file: 'apps/server/src/planted.ts', text, compositionRoots: [], typesSpecifiers: [TYPES_SPECIFIER] }).length,
    ).toBe(1);
  });

  it('flags a type-only import of a types subpath that does not point into a types folder', () => {
    const text = "import type { X } from '@akasha/jev-client/types';";
    expect(deepImportViolationsOf({ file: 'apps/server/src/planted.ts', text, compositionRoots: [], typesSpecifiers: [] }).length).toBe(1);
  });

  it('lists a types subpath whose export points into a types folder', () => {
    const manifests = [
      {
        file: 'libs/jev-client/package.json',
        text: JSON.stringify({ name: '@akasha/jev-client', exports: { './types': './src/types/jev-client.types.ts' } }),
      },
    ];
    expect(typesSpecifiersOf({ manifests })).toEqual([TYPES_SPECIFIER]);
  });

  it('does not list a types subpath whose export points outside a types folder', () => {
    const manifests = [
      {
        file: 'libs/jev-client/package.json',
        text: JSON.stringify({ name: '@akasha/jev-client', exports: { './types': './src/jev-client.ts' } }),
      },
    ];
    expect(typesSpecifiersOf({ manifests })).toEqual([]);
  });

  it('flags a deep source import of a package from a lib adapter', () => {
    expect(deepImportViolationsOf({ file: 'libs/client/src/adapters/planted.ts', text: SOURCE_SUBPATH, compositionRoots: [] }).length).toBe(
      1,
    );
  });

  it('allows the test-support subpath of a package from a test file', () => {
    expect(
      deepImportViolationsOf({
        file: 'libs/store-sqlite/test/sql-search-store.test.ts',
        text: "import { describeSearchStoreContract } from '@akasha/core/test-support';",
      }),
    ).toEqual([]);
  });

  it('flags the test-support subpath of a package from business code', () => {
    expect(
      deepImportViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: "import { describeSearchStoreContract } from '@akasha/core/test-support';",
      }).length,
    ).toBe(1);
  });

  it('reports the rule name and the specifier', () => {
    expect(deepImportViolationsOf({ file: 'apps/server/src/planted.ts', text: SOURCE_SUBPATH, compositionRoots: [] })).toEqual([
      { file: 'apps/server/src/planted.ts', rule: Rule.DeepImportAdaptersOnly, detail: '@akasha/jev-client/src/z' },
    ]);
  });
});

describe('import direction rule', () => {
  const SUPPORT_DIRS = { core: 'libs/core', client: 'libs/client', 'adapter-support': 'libs/adapter-support' };

  it('lets an adapter file of a product library import an adapter package', () => {
    const text = "import { detailOf } from '@akasha/adapter-support';";
    expect(
      importViolationsOf({
        file: 'libs/client/src/adapters/planted.ts',
        text,
        packageDirs: SUPPORT_DIRS,
        adapterDirectories: ['libs/adapter-support'],
      }),
    ).toEqual([]);
  });

  it('flags business code of a product library importing an adapter package', () => {
    const text = "import { detailOf } from '@akasha/adapter-support';";
    expect(
      importViolationsOf({
        file: 'libs/client/src/planted.ts',
        text,
        packageDirs: SUPPORT_DIRS,
        adapterDirectories: ['libs/adapter-support'],
      }).length,
    ).toBe(1);
  });

  it('flags libs/core importing another workspace package', () => {
    const violations = importViolationsOf({ file: 'libs/core/src/planted.ts', text: "import { x } from '@akasha/jev-client';" });
    expect(violations.length).toBe(1);
  });

  it('flags libs/core importing the processor registry', () => {
    const violations = importViolationsOf({ file: 'libs/core/src/planted.ts', text: "import { x } from '@akasha/processors';" });
    expect(violations.length).toBe(1);
  });

  it('flags libs/core importing a Node module', () => {
    const violations = importViolationsOf({ file: 'libs/core/src/planted.ts', text: "import { readFileSync } from 'node:fs';" });
    expect(violations.length).toBe(1);
  });

  it('flags libs/client importing a Node module', () => {
    const violations = importViolationsOf({ file: 'libs/client/src/planted.ts', text: "import { readFileSync } from 'node:fs';" });
    expect(violations.length).toBe(1);
  });

  it('flags libs/client importing a Cloudflare module', () => {
    const violations = importViolationsOf({ file: 'libs/client/src/planted.ts', text: "import { env } from 'cloudflare:workers';" });
    expect(violations.length).toBe(1);
  });

  it('flags libs/core test files importing another workspace package', () => {
    const violations = importViolationsOf({ file: 'libs/core/test/planted.test.ts', text: "import { x } from '@akasha/jev-client';" });
    expect(violations.length).toBe(1);
  });

  it('allows libs/core to import its own files', () => {
    const violations = importViolationsOf({ file: 'libs/core/src/planted.ts', text: "import { y } from './other';" });
    expect(violations).toEqual([]);
  });

  it('flags a lib importing anything but core', () => {
    const violations = importViolationsOf({ file: 'libs/jev-client/src/planted.ts', text: "import { z } from '@akasha/cli';" });
    expect(violations.length).toBe(1);
  });

  it('allows a lib to import core', () => {
    const violations = importViolationsOf({ file: 'libs/jev-client/src/planted.ts', text: "import { c } from '@akasha/core';" });
    expect(violations).toEqual([]);
  });

  it('flags an app importing a tool', () => {
    const violations = importViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "import { t } from '../../../tools/cli/src/constants';",
    });
    expect(violations.length).toBe(1);
  });

  it('allows an app to import a lib', () => {
    const violations = importViolationsOf({ file: 'apps/server/src/planted.ts', text: "import { c } from '@akasha/core';" });
    expect(violations).toEqual([]);
  });

  it('flags any package importing an app', () => {
    const violations = importViolationsOf({
      file: 'tools/e2e/src/planted.ts',
      text: "import { s } from '../../../apps/server/src/brain';",
    });
    expect(violations.length).toBe(1);
  });

  it('flags a deep import into another workspace package', () => {
    const violations = importViolationsOf({
      file: 'tools/recall-eval/src/planted.ts',
      text: "import { k } from '@akasha/cli/src/constants';",
    });
    expect(violations.length).toBe(1);
  });
});

describe('forbidden API rule', () => {
  it.each([
    ['Date.now()', 'const at = Date.now();'],
    ['new Date()', 'const at = new Date();'],
    ['Math.random', 'const jitter = Math.random();'],
    ['randomUUID', 'const id = crypto.randomUUID();'],
    ['fetch', 'await fetch(url);'],
    ['window.fetch', 'const response = await window.fetch(url);'],
    ['globalThis.fetch', 'const response = await globalThis.fetch(url);'],
    ['setTimeout', 'setTimeout(run, 10);'],
    ['performance.now', 'const started = performance.now();'],
    ['env.X', 'const db = env.DIRECTORY;'],
  ])('flags %s in a plain libs file', (_name, line) => {
    expect(
      forbiddenApiViolationsOf({ file: 'libs/core/src/planted.ts', text: line, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('flags a forbidden call in a plain apps/server file', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: 'const at = Date.now();',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it.each([
    'tools/cli/src/move-command.ts',
    'tools/cli/src/planted.ts',
    'tools/docs-check/src/planted.ts',
    'apps/media-container/src/planted.ts',
    'apps/future-app/src/planted.ts',
  ])('flags a forbidden call in a plain file under %s', (file) => {
    expect(forbiddenApiViolationsOf({ file, text: 'const at = Date.now();', compositionRoots: TEST_COMPOSITION_ROOTS }).length).toBe(1);
  });

  it('allows the same calls in a node adapters file', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'tools/cli/src/adapters/node-adapters.ts',
        text: 'const at = Date.now();',
        adapterDirectories: ADAPTER_DIRECTORIES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('allows the same calls in an adapter file', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'libs/jev-client/src/adapters/planted-adapter.ts',
        text: 'await fetch(url);',
        adapterDirectories: ADAPTER_DIRECTORIES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      forbiddenApiViolationsOf({
        file: 'apps/server/src/adapters/media-blob-adapter.ts',
        text: 'const db = env.MEDIA;',
        adapterDirectories: ADAPTER_DIRECTORIES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('flags a raw forbidden API in the composition root, which must compose an adapter instead', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'await fetch(url);',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('flags a raw forbidden API in the recall evaluation entry point, a detected root', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'tools/recall-eval/src/main.ts',
        text: 'const at = Date.now();',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('flags a raw forbidden API in the rules baseline script, a detected root', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'tools/benchmark/src/run-rules-baseline.ts',
        text: 'await fetch(url);',
        compositionRoots: ['tools/benchmark/src/run-rules-baseline.ts'],
      }).length,
    ).toBe(1);
  });

  it('lets a composition root call a system default, which is not a raw API', () => {
    expect(
      systemDefaultViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'export const clock = systemClock();',
        systemNames: ['systemClock'],
        compositionRoots: ['apps/server/src/index.ts'],
      }),
    ).toEqual([]);
  });

  it('ignores commented-out code', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'libs/core/src/planted.ts',
        text: '// const at = Date.now();',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('flags an env binding read through a property', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: 'const db = this.env.DIRECTORY;',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([{ file: 'apps/server/src/planted.ts', rule: Rule.ForbiddenApi, detail: 'env binding' }]);
  });

  it('ignores the test files', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'libs/core/test/planted.test.ts',
        text: 'const at = Date.now();',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });
});

describe('forbidden API rule, by syntax tree', () => {
  it.each([
    ['a parameter default to Date.now', 'export function build({ clock = Date.now }: { clock?: () => number }) {}', 'Date.now'],
    ['a parameter default to fetch', 'export function build({ fetcher = fetch }: { fetcher?: typeof fetch }) {}', 'fetch'],
    ['a constant alias of Date.now', 'const now = Date.now;', 'Date.now'],
    ['a continuation line that starts with a star', 'const total = 2\n  * Date.now();', 'Date.now'],
    ['new Date with no argument', 'const at = new Date();', 'new Date()'],
    ['crypto.getRandomValues', 'crypto.getRandomValues(bytes);', 'getRandomValues'],
    ['crypto.subtle', 'await crypto.subtle.digest(algorithm, bytes);', 'crypto.subtle'],
    ['AbortSignal.timeout', 'const signal = AbortSignal.timeout(1000);', 'AbortSignal.timeout'],
    ['a lowercase env binding', 'const db = env.media;', 'env binding'],
    ['window.fetch as a value', 'const send = window.fetch;', 'fetch'],
  ])('flags %s', (_name, text, detail) => {
    expect(forbiddenApiViolationsOf({ file: 'libs/core/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual([
      { file: 'libs/core/src/planted.ts', rule: Rule.ForbiddenApi, detail },
    ]);
  });

  it.each([
    ['new Date with an argument', 'const at = new Date(input);'],
    ['a property named like a forbidden call', 'const fetched = response.fetch;'],
  ])('allows %s', (_name, text) => {
    expect(forbiddenApiViolationsOf({ file: 'libs/core/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual([]);
  });

  it.each(['tools/benchmark/src/planted.ts', 'tools/recall-eval/src/planted.ts'])('flags a forbidden call in %s', (file) => {
    expect(forbiddenApiViolationsOf({ file, text: 'const at = Date.now();', compositionRoots: TEST_COMPOSITION_ROOTS }).length).toBe(1);
  });

  it('allows the adapters of the benchmark and the recall evaluation', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'tools/benchmark/src/adapters/jev-adapter.ts',
        text: 'await fetch(url);',
        adapterDirectories: ADAPTER_DIRECTORIES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('does not exempt an adapter-named file outside the adapter packages', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'libs/core/src/planted-adapter.ts',
        text: 'const at = Date.now();',
        adapterDirectories: ADAPTER_DIRECTORIES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });
});

const SYSTEM_NAMES = ['systemClock', 'systemRandom'];

describe('system default rule', () => {
  it('ignores an identifier that only looks like a system implementation', () => {
    expect(
      systemDefaultViolationsOf({
        file: 'tools/docs-check/src/planted.ts',
        text: 'const systemName = "x";',
        systemNames: SYSTEM_NAMES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('flags a parameter that defaults to a system implementation outside the composition root', () => {
    const text = 'export function saveChallenge({ clock = systemClock, random = systemRandom }: { clock?: Clock; random?: Random }) {}';
    expect(
      systemDefaultViolationsOf({
        file: 'apps/server/src/challenges.ts',
        text,
        systemNames: SYSTEM_NAMES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([
      { file: 'apps/server/src/challenges.ts', rule: Rule.SystemDefault, detail: 'systemClock' },
      { file: 'apps/server/src/challenges.ts', rule: Rule.SystemDefault, detail: 'systemRandom' },
    ]);
  });

  it('allows the default in the composition roots', () => {
    const text = 'export function build({ clock = systemClock }: { clock?: Clock }) {}';
    expect(
      systemDefaultViolationsOf({
        file: 'apps/server/src/index.ts',
        text,
        systemNames: SYSTEM_NAMES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      systemDefaultViolationsOf({
        file: 'apps/server/src/brain-store.ts',
        text,
        systemNames: SYSTEM_NAMES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('flags a system implementation assigned to a constant, and allows the export that defines it', () => {
    expect(
      systemDefaultViolationsOf({
        file: 'apps/server/src/challenges.ts',
        text: 'const clock = systemClock;',
        systemNames: SYSTEM_NAMES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      systemDefaultViolationsOf({
        file: 'apps/server/src/adapters/pause-adapter.ts',
        text: 'const clock = systemClock;',
        systemNames: SYSTEM_NAMES,
        adapterDirectories: ADAPTER_DIRECTORIES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      systemDefaultViolationsOf({
        file: 'libs/core/src/clock.ts',
        text: 'export const systemClock: Clock = { now: () => 1 };',
        systemNames: SYSTEM_NAMES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });
});

describe('sql now rule', () => {
  it('flags a SQL clock read in a library or app source file', () => {
    const text = "const sql = \"SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')\";";
    expect(sqlNowViolationsOf({ file: 'apps/server/src/planted.ts', text })).toEqual([
      { file: 'apps/server/src/planted.ts', rule: Rule.SqlNow, detail: "'now'" },
    ]);
  });

  it('does not flag a test file or a JavaScript clock read', () => {
    expect(sqlNowViolationsOf({ file: 'apps/server/test/planted.test.ts', text: "strftime('now')" })).toEqual([]);
    expect(sqlNowViolationsOf({ file: 'apps/server/src/planted.ts', text: 'const now = clock.now();' })).toEqual([]);
  });
});

describe('network I/O rule', () => {
  it.each([
    'const response = await fetch(url);',
    'const socket = new WebSocket(url);',
    'const request = new XMLHttpRequest();',
    'const stream = new EventSource(url);',
    'navigator.sendBeacon(url, body);',
    "import { request } from 'node:https';",
  ])('flags network I/O in a library: %s', (text) => {
    expect(networkViolationsOf({ file: 'libs/core/src/planted.ts', text }).length).toBe(1);
  });

  it('flags fetch passed as a value in a library', () => {
    expect(networkViolationsOf({ file: 'libs/client/src/planted.ts', text: 'const fetcher = fetch;' }).length).toBe(1);
  });

  it('allows a type that names fetch', () => {
    expect(networkViolationsOf({ file: 'libs/client/src/planted.ts', text: 'export type Fetcher = typeof fetch;' })).toEqual([]);
  });

  it('allows node:http in a file under src/adapters of an adapter package', () => {
    const file = 'libs/planted-listener/src/adapters/listener.ts';
    const text = "import { createServer } from 'node:http';";
    expect(networkViolationsOf({ file, text, adapterDirectories: ['libs/planted-listener'] })).toEqual([]);
  });

  it('flags node:http in a library file outside src/adapters', () => {
    const file = 'libs/planted-listener/src/listener.ts';
    const text = "import { createServer } from 'node:http';";
    expect(networkViolationsOf({ file, text, adapterDirectories: ['libs/planted-listener'] }).length).toBe(1);
  });

  it('flags node:http in an adapters folder of a package without the adapter role', () => {
    const file = 'libs/planted-listener/src/adapters/listener.ts';
    const text = "import { createServer } from 'node:http';";
    expect(networkViolationsOf({ file, text, adapterDirectories: [] }).length).toBe(1);
  });

  it('allows fetch in a file that a registered processor declares', () => {
    expect(networkViolationsOf({ file: 'libs/jev-client/src/adapters/jev-client.ts', text: 'await fetch(url);' })).toEqual([]);
  });

  it('flags fetch in a file that no registered processor declares, even by its name', () => {
    expect(networkViolationsOf({ file: 'libs/jev-client/src/planted.ts', text: 'await fetch(url);' }).length).toBe(1);
    expect(networkViolationsOf({ file: 'apps/server/src/openai-adapter.ts', text: 'await fetch(url);' }).length).toBe(1);
  });

  it('allows the media container server to listen, since it sends nothing outbound', () => {
    expect(networkViolationsOf({ file: 'apps/media-container/src/main.ts', text: "import { createServer } from 'node:http';" })).toEqual(
      [],
    );
  });

  it('flags fetch in a server source file that no registered processor declares', () => {
    expect(networkViolationsOf({ file: 'apps/server/src/planted.ts', text: 'await fetch(url);' }).length).toBe(1);
  });

  it('ignores commented-out code and the test files', () => {
    expect(networkViolationsOf({ file: 'libs/core/src/planted.ts', text: '// await fetch(url);' })).toEqual([]);
    expect(networkViolationsOf({ file: 'libs/core/test/planted.test.ts', text: 'await fetch(url);' })).toEqual([]);
  });
});

describe('outbound host rule', () => {
  it('flags an unregistered host in a server source file', () => {
    expect(
      hostViolationsOf({ file: 'apps/server/src/planted.ts', text: "const url = 'https://api.unregistered.example/v1';" }).length,
    ).toBe(1);
  });

  it('flags an unregistered host in a library source file', () => {
    expect(hostViolationsOf({ file: 'libs/core/src/planted.ts', text: "const url = 'https://api.unregistered.example/v1';" }).length).toBe(
      1,
    );
  });

  it('allows a registered processor host', () => {
    expect(hostViolationsOf({ file: 'libs/core/src/planted.ts', text: "const url = 'https://api.typesafe.ai/v1/systemone';" })).toEqual([]);
  });

  it('allows a loopback host and prose that only mentions a URL', () => {
    const text = "const origin = 'http://localhost:8787';\nconst message = 'pass it in full, for example https://akasha.example';";
    expect(hostViolationsOf({ file: 'apps/server/src/planted.ts', text })).toEqual([]);
  });

  it('allows an unregistered host inside an adapters folder, where the wire endpoint lives', () => {
    expect(hostViolationsOf({ file: 'apps/server/src/adapters/planted-adapter.ts', text: "const origin = 'http://container';" })).toEqual(
      [],
    );
  });

  it('flags an unregistered host in a wrangler configuration variable', () => {
    const text = 'JEV_SYSTEM_ONE_URL = "https://api.unregistered.example/v1"\n';
    expect(hostViolationsOf({ file: 'apps/server/wrangler.toml', text }).length).toBe(1);
  });

  it('flags an unregistered host in a wrangler variable whatever its name', () => {
    expect(
      hostViolationsOf({ file: 'apps/server/wrangler.toml', text: 'JEV_ENDPOINT = "https://api.unregistered.example/v1"\n' }).length,
    ).toBe(1);
    expect(hostViolationsOf({ file: 'apps/server/wrangler.toml', text: 'API_BASE = "https://api.unregistered.example"\n' }).length).toBe(1);
  });

  it('allows the Worker own route host, and every registered host in a comma-separated list', () => {
    const text = [
      'routes = [{ pattern = "akasha.example.com", custom_domain = true }]',
      'PUBLIC_ORIGIN = "https://akasha.example.com"',
      'TRUSTED_REDIRECT_URIS = "https://claude.ai/api/mcp/auth_callback,https://claude.com/api/mcp/auth_callback"',
      '',
    ].join('\n');
    expect(hostViolationsOf({ file: 'apps/server/wrangler.toml', text })).toEqual([]);
  });

  it('allows a registered host in a wrangler configuration variable', () => {
    const text = 'JEV_SYSTEM_ONE_URL = "https://api.typesafe.ai/v1/systemone"\n';
    expect(hostViolationsOf({ file: 'apps/server/wrangler.toml', text })).toEqual([]);
  });
});

describe('vendor host rule', () => {
  const OPENROUTER_TEXT = "const url = 'https://openrouter.ai/api/v1';";
  it('flags a registered vendor host in a tool source file outside an adapter folder', () => {
    expect(vendorHostViolationsOf({ file: 'tools/benchmark/src/planted.ts', text: OPENROUTER_TEXT, adapterDirectories: [] }).length).toBe(
      1,
    );
  });
  it('flags a registered vendor host in an app or library source file outside an adapter', () => {
    expect(
      vendorHostViolationsOf({ file: 'apps/media-container/src/planted.ts', text: OPENROUTER_TEXT, adapterDirectories: [] }).length,
    ).toBe(1);
    expect(vendorHostViolationsOf({ file: 'libs/core/src/planted.ts', text: OPENROUTER_TEXT, adapterDirectories: [] }).length).toBe(1);
  });
  it('allows the vendor host inside an adapters folder', () => {
    expect(
      vendorHostViolationsOf({ file: 'tools/benchmark/src/adapters/planted-adapter.ts', text: OPENROUTER_TEXT, adapterDirectories: [] }),
    ).toEqual([]);
  });
  it('allows the vendor host in a file of an adapter package', () => {
    expect(
      vendorHostViolationsOf({
        file: 'libs/planted-adapter/src/planted.ts',
        text: OPENROUTER_TEXT,
        adapterDirectories: ['libs/planted-adapter'],
      }),
    ).toEqual([]);
  });
  it('does not let an adapter package exempt its tool source, only an adapters folder', () => {
    expect(
      vendorHostViolationsOf({ file: 'tools/benchmark/src/planted.ts', text: OPENROUTER_TEXT, adapterDirectories: ['tools/benchmark'] })
        .length,
    ).toBe(1);
  });
  it('allows the vendor host in a test file and in the processor host list', () => {
    expect(vendorHostViolationsOf({ file: 'tools/benchmark/src/planted.test.ts', text: OPENROUTER_TEXT, adapterDirectories: [] })).toEqual(
      [],
    );
    expect(
      vendorHostViolationsOf({ file: 'libs/processors/src/external-processors.ts', text: OPENROUTER_TEXT, adapterDirectories: [] }),
    ).toEqual([]);
  });
  it('ignores a host that is not registered', () => {
    expect(
      vendorHostViolationsOf({
        file: 'tools/benchmark/src/planted.ts',
        text: "const url = 'https://api.unregistered.example/v1';",
        adapterDirectories: [],
      }),
    ).toEqual([]);
  });
});

describe('dynamic and concatenated URL rule', () => {
  it('flags a URL whose host is a template substitution', () => {
    const text = 'const url = `https://${base}/v1`;';
    expect(hostViolationsOf({ file: 'apps/server/src/planted.ts', text })).toEqual([
      { file: 'apps/server/src/planted.ts', rule: Rule.Host, detail: 'dynamic host' },
    ]);
  });

  it('allows a template whose host is static and registered', () => {
    expect(hostViolationsOf({ file: 'apps/server/src/planted.ts', text: 'const url = `https://api.typesafe.ai/v1/${path}`;' })).toEqual([]);
  });

  it('flags a concatenation whose host is dynamic', () => {
    expect(hostViolationsOf({ file: 'apps/server/src/planted.ts', text: "const url = 'https://' + base;" }).length).toBe(1);
  });

  it('flags a concatenation whose static host is unregistered', () => {
    expect(
      hostViolationsOf({ file: 'apps/server/src/planted.ts', text: "const url = 'https://api.unregistered.example/' + path;" }).length,
    ).toBe(1);
  });
});

describe('runtime dependency rule', () => {
  const allowed = ['zod', 'agents'];

  it('flags a third-party SDK imported by a core package', () => {
    const text = "import OpenAI from 'openai';";
    expect(runtimeDependencyViolationsOf({ file: 'apps/server/src/planted.ts', text, allowed }).length).toBe(1);
    expect(
      runtimeDependencyViolationsOf({ file: 'libs/core/src/planted.ts', text: "import { GoogleGenAI } from '@google/genai';", allowed })
        .length,
    ).toBe(1);
  });

  it('allows listed packages, workspace packages, Node and Cloudflare modules, and relative imports', () => {
    const text = [
      "import { z } from 'zod';",
      "import { Agent } from 'agents/mcp/server';",
      "import { createHash } from 'node:crypto';",
      "import { DurableObject } from 'cloudflare:workers';",
      "import { runJev } from '@akasha/jev-client';",
      "import { local } from './local';",
    ].join('\n');
    expect(runtimeDependencyViolationsOf({ file: 'apps/server/src/planted.ts', text, allowed: [...allowed] })).toEqual([]);
  });

  it('ignores test files and packages outside the core packages', () => {
    expect(runtimeDependencyViolationsOf({ file: 'apps/server/test/planted.ts', text: "import OpenAI from 'openai';", allowed })).toEqual(
      [],
    );
    expect(
      runtimeDependencyViolationsOf({ file: 'tools/benchmark/src/planted.ts', text: "import OpenAI from 'openai';", allowed }),
    ).toEqual([]);
  });

  it('flags a runtime dependency in a core package manifest that is not listed', () => {
    const text = JSON.stringify({ dependencies: { openai: '5.0.0', zod: '4.6.7', '@akasha/core': 'workspace:*' } });
    expect(manifestViolationsOf({ file: 'apps/server/package.json', text, allowed }).length).toBe(1);
  });

  it('ignores development dependencies in a manifest', () => {
    const text = JSON.stringify({ devDependencies: { openai: '5.0.0' }, dependencies: { zod: '4.6.7' } });
    expect(manifestViolationsOf({ file: 'apps/server/package.json', text, allowed })).toEqual([]);
  });
});

describe('mcp sdk isolation rule', () => {
  const sdkImport = "import type { McpServer } from '@modelcontextprotocol/server';";

  it('flags the MCP SDK imported by server code outside the mcp adapter', () => {
    expect(mcpSdkIsolationViolationsOf({ file: 'apps/server/src/planted.ts', text: sdkImport }).length).toBe(1);
    expect(mcpSdkIsolationViolationsOf({ file: 'apps/server/src/adapters/planted.ts', text: sdkImport }).length).toBe(1);
  });

  it('treats a nested folder of the adapters folder as adapter code', () => {
    const text = "import { mcpToolServerOf } from './tool-server';";
    expect(
      adapterImportDirectionViolationsOf({
        file: 'apps/server/src/adapters/mcp/server.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('allows the MCP SDK inside the mcp adapter, in tests and outside the server', () => {
    expect(mcpSdkIsolationViolationsOf({ file: 'apps/server/src/adapters/mcp/planted.ts', text: sdkImport })).toEqual([]);
    expect(mcpSdkIsolationViolationsOf({ file: 'apps/server/test/planted.ts', text: sdkImport })).toEqual([]);
    expect(mcpSdkIsolationViolationsOf({ file: 'tools/architecture/src/planted.ts', text: sdkImport })).toEqual([]);
  });
});

describe('production test import rule', () => {
  it('flags production code that imports a test folder or a test-support module', () => {
    expect(
      productionTestImportViolationsOf({
        file: 'apps/server/scripts/planted.ts',
        text: "import { testRandom } from '../test/system-random';",
      }),
    ).toEqual([{ file: 'apps/server/scripts/planted.ts', rule: Rule.ProductionTestImport, detail: '../test/system-random' }]);
    expect(
      productionTestImportViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: "import { fakeClock } from './clock.test-support';",
      }),
    ).toEqual([{ file: 'apps/server/src/planted.ts', rule: Rule.ProductionTestImport, detail: './clock.test-support' }]);
  });

  it('allows test code to import test folders and test-support modules', () => {
    const text = "import { testRandom } from '../test/system-random';";
    expect(productionTestImportViolationsOf({ file: 'apps/server/test/planted.test.ts', text })).toEqual([]);
    expect(productionTestImportViolationsOf({ file: 'apps/server/e2e/planted.ts', text })).toEqual([]);
    expect(productionTestImportViolationsOf({ file: 'libs/core/test-support/index.ts', text })).toEqual([]);
    expect(productionTestImportViolationsOf({ file: 'apps/server/vitest.config.ts', text })).toEqual([]);
  });

  it('ignores specifiers that only contain the word test', () => {
    expect(
      productionTestImportViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: "import { rules } from './contest/rules';\nimport { tester } from './tester';",
      }),
    ).toEqual([]);
  });
});

describe('processor import rule', () => {
  it('flags the TypeSafe client imported outside the composition root', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(processorImportViolationsOf({ file: 'apps/server/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length).toBe(
      1,
    );
  });

  it('flags the TypeSafe client imported from a library or a tool', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(processorImportViolationsOf({ file: 'libs/client/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length).toBe(
      1,
    );
    expect(
      processorImportViolationsOf({ file: 'tools/benchmark/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('allows the TypeSafe client in the composition root and in the processor adapter', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(processorImportViolationsOf({ file: 'apps/server/src/index.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual([]);
    expect(
      processorImportViolationsOf({ file: 'apps/server/src/brain-store.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
    expect(
      processorImportViolationsOf({
        file: 'apps/server/src/adapters/source-verifier-adapter.ts',
        text,
        adapterDirectories: ADAPTER_DIRECTORIES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('flags an adapter imported from anything but a composition root', () => {
    const text = "import { estimateVerifyUsd } from './import-cost-adapter';";
    expect(
      processorImportViolationsOf({ file: 'tools/cli/src/move-command.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
    expect(processorImportViolationsOf({ file: 'tools/cli/src/main.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual([]);
  });

  it('flags the TypeSafe client imported from a test file outside the adapter', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(
      processorImportViolationsOf({ file: 'tools/e2e/src/planted.test.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('flags a processor import from a file that is only named like an adapter', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(
      processorImportViolationsOf({ file: 'apps/server/src/planted-client.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('lets an adapter be imported by its own unit test of the same basename', () => {
    const text = "import { pauseOf } from '../src/pause-adapter';";
    expect(
      processorImportViolationsOf({
        file: 'apps/server/test/adapters/pause-adapter.test.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('lets an adapter be imported by its own test of another kind, such as a live test', () => {
    const text = "import { openrouterEdgeExtractor } from '../src/openrouter-edge-extractor-adapter';";
    expect(
      processorImportViolationsOf({
        file: 'libs/edge-extractor-openrouter/live/adapters/openrouter-edge-extractor-adapter.live.test.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('flags an adapter imported by a live test of another adapter name', () => {
    const text = "import { randomOf } from '../src/random-adapter';";
    expect(
      processorImportViolationsOf({ file: 'apps/server/test/pause-adapter.live.test.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })
        .length,
    ).toBe(1);
  });

  it('lets an adapter be imported by any contract test', () => {
    const text = "import { randomOf } from '../src/random-adapter';";
    expect(
      processorImportViolationsOf({ file: 'apps/server/test/random.contract.test.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }),
    ).toEqual([]);
  });

  it('flags an adapter imported by a test of another name', () => {
    const text = "import { pauseOf } from '../src/pause-adapter';";
    expect(
      processorImportViolationsOf({ file: 'apps/server/test/verifier.test.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('flags an adapter imported by its own unit test under a different adapter name', () => {
    const text = "import { randomOf } from '../src/random-adapter';";
    expect(
      processorImportViolationsOf({ file: 'apps/server/test/pause.test.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('flags an adapter imported from a source file, even one named after it', () => {
    const text = "import { pauseOf } from './pause-adapter';";
    expect(processorImportViolationsOf({ file: 'apps/server/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length).toBe(
      1,
    );
  });

  it('flags an adapter imported from a file named like a contract test without the contract suffix', () => {
    const text = "import { randomOf } from '../src/random-adapter';";
    expect(
      processorImportViolationsOf({ file: 'apps/server/test/random.test.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });
});

describe('root-reexport', () => {
  const ROOT = 'apps/server/src/index.ts';
  const COMPOSITION_ROOTS = [ROOT];
  const DURABLE_OBJECT_CLASS_NAMES = ['BrainStore'];

  function violationsOf({ text, compositionRoots = COMPOSITION_ROOTS }: { text: string; compositionRoots?: string[] }): Violation[] {
    return rootReexportViolationsOf({ file: ROOT, text, compositionRoots, durableObjectClassNames: DURABLE_OBJECT_CLASS_NAMES });
  }

  it('flags a named re-export of an adapter from a production root', () => {
    const violations = violationsOf({ text: "export { extractorOf } from './adapters/extractor-adapter';" });
    expect(violations).toEqual([expect.objectContaining({ file: ROOT, rule: Rule.RootReexport })]);
  });

  it('flags a star re-export of an adapter from a production root', () => {
    expect(violationsOf({ text: "export * from './adapters/extractor-adapter';" })).toHaveLength(1);
  });

  it('flags only the names the platform does not require when one statement mixes them', () => {
    const text = "export { BrainStore, extractorOf } from './adapters/durable-brain-store';";
    expect(violationsOf({ text })).toHaveLength(1);
  });

  it('allows the class a wrangler binding declares to be re-exported from the entry', () => {
    expect(violationsOf({ text: "export { BrainStore } from './adapters/durable-brain-store';" })).toEqual([]);
  });

  it('does not judge a file that is not a composition root', () => {
    expect(violationsOf({ text: "export { extractorOf } from './adapters/extractor-adapter';", compositionRoots: [] })).toEqual([]);
  });

  it('does not flag a re-export of a module outside an adapters folder', () => {
    expect(violationsOf({ text: "export { instantOf } from './time';" })).toEqual([]);
  });

  it('reads the allowed classes from the wrangler configuration, not from a list of names', () => {
    const wranglerConfigs = [
      { file: 'apps/server/wrangler.toml', text: '[[durable_objects.bindings]]\nname = "BRAIN"\nclass_name = "BrainStore"\n' },
    ];
    expect(durableObjectClassNamesOf({ wranglerConfigs })).toEqual(['BrainStore']);
  });
});

describe('composition roots come from entry points only', () => {
  const DOMAIN_EXPORT = 'export function build() {}';

  it('treats a file as a root only when it is detected as an entry point', () => {
    expect(rootContentViolationsOf({ file: 'apps/server/src/index.ts', text: DOMAIN_EXPORT, compositionRoots: [] })).toEqual([]);
  });

  it('treats the recall evaluation entry and the rules baseline script as roots once detected', () => {
    expect(
      rootContentViolationsOf({
        file: 'tools/recall-eval/src/main.ts',
        text: DOMAIN_EXPORT,
        compositionRoots: ['tools/recall-eval/src/main.ts'],
      }).length,
    ).toBe(1);
    expect(
      rootContentViolationsOf({
        file: 'tools/benchmark/src/run-rules-baseline.ts',
        text: DOMAIN_EXPORT,
        compositionRoots: ['tools/benchmark/src/run-rules-baseline.ts'],
      }).length,
    ).toBe(1);
  });

  it('detects the recall evaluation entry and the rules baseline script from their package scripts', () => {
    const manifests = [
      { file: 'tools/recall-eval/package.json', text: JSON.stringify({ scripts: { 'recall-eval': 'tsx src/main.ts' } }) },
      { file: 'tools/benchmark/package.json', text: JSON.stringify({ scripts: { 'baseline:rules': 'tsx src/run-rules-baseline.ts' } }) },
    ];
    expect(compositionRootsOf({ manifests, wranglerConfigs: [], sourceFiles: [] })).toEqual([
      'tools/benchmark/src/run-rules-baseline.ts',
      'tools/recall-eval/src/main.ts',
    ]);
  });

  it('does not treat a library main field as an entry point', () => {
    const manifests = [{ file: 'libs/free-port/package.json', text: JSON.stringify({ main: './src/adapters/free-port-adapter.ts' }) }];
    expect(compositionRootsOf({ manifests, wranglerConfigs: [], sourceFiles: [] })).toEqual([]);
  });
});

describe('composition root factories', () => {
  const FACTORY_WIRING = 'export function cliOauthPortsOf() { return { oauthClient: oauthClientOf() }; }';
  const COMPOSITION_ROOTS = ['tools/cli/src/cli-wiring.ts'];

  it('counts a factory file of a package adapters subpath as an adapter call', () => {
    const text = `import { oauthClientOf } from '@akasha/client/adapters/oauth-client';
${FACTORY_WIRING}`;
    expect(rootContentViolationsOf({ file: 'tools/cli/src/cli-wiring.ts', text, compositionRoots: COMPOSITION_ROOTS })).toEqual([]);
  });

  it('does not count a factory imported from the package barrel as an adapter call', () => {
    const text = `import { oauthClientOf } from '@akasha/client';
${FACTORY_WIRING}`;
    expect(rootContentViolationsOf({ file: 'tools/cli/src/cli-wiring.ts', text, compositionRoots: COMPOSITION_ROOTS }).length).toBe(1);
  });
});

describe('composition root content', () => {
  it('flags a function, an enum, a value or a plain class exported from a root', () => {
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'export function build() {}',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'export enum Planted { A = "a" }',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'export const planted = 1;',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'export class Planted extends Error {}',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('allows the Durable Object and worker classes, re-exports, default exports and types', () => {
    const durable = 'export class BrainStore extends DurableObject<Cloudflare.Env> {}';
    const subclass = 'export class BrainStore extends CoreBrainStore {}';
    expect(rootContentViolationsOf({ file: 'apps/server/e2e/worker.ts', text: durable, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual(
      [],
    );
    expect(rootContentViolationsOf({ file: 'apps/server/src/index.ts', text: subclass, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual(
      [],
    );
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/index.ts',
        text: "export { createApplication } from './application';",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'export default { fetch() {} };',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'export type Grant = { role: string };',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('allows a function that takes the binding environment, and only that', () => {
    const reader = 'export function operatorTokenOf({ env }: { env: Cloudflare.Env }): string | undefined { return env.OPERATOR_TOKEN; }';
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'export function createApplication({ origin }: { origin: string }) {}',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('checks no file outside the composition roots', () => {
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: 'export function build() {}',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });
});

describe('locale literals and calls', () => {
  it('flags the UTC literal, a browser locale, an IANA zone and a locale literal passed to a locale method', () => {
    expect(localeViolationsOf({ file: 'apps/server/src/planted.ts', text: "const zone = 'UTC';" })).toEqual([
      { file: 'apps/server/src/planted.ts', rule: 'locale', detail: 'UTC' },
    ]);
    expect(localeViolationsOf({ file: 'apps/server/src/planted.ts', text: "const tag = 'pt-BR';" }).length).toBe(1);
    expect(localeViolationsOf({ file: 'apps/server/src/planted.ts', text: "const zone = 'America/Sao_Paulo';" }).length).toBe(1);
    expect(localeViolationsOf({ file: 'apps/server/src/planted.ts', text: "a.localeCompare(b, 'en');" }).length).toBe(1);
  });

  it('flags a locale method or Intl constructor called without a locale argument', () => {
    expect(localeViolationsOf({ file: 'apps/server/src/planted.ts', text: 'const label = value.toLocaleString();' }).length).toBe(1);
    expect(localeViolationsOf({ file: 'apps/server/src/planted.ts', text: 'const order = a.localeCompare(b);' }).length).toBe(1);
    expect(localeViolationsOf({ file: 'apps/server/src/planted.ts', text: 'const format = new Intl.DateTimeFormat();' }).length).toBe(1);
  });

  it('allows a locale passed as a variable, and the locale module itself', () => {
    expect(localeViolationsOf({ file: 'apps/server/src/planted.ts', text: 'const label = value.toLocaleString(locale);' })).toEqual([]);
    expect(localeViolationsOf({ file: 'libs/core/src/locale.ts', text: "export const DEFAULT_TIME_ZONE = 'UTC';" })).toEqual([]);
  });

  it('ignores the test files', () => {
    expect(localeViolationsOf({ file: 'apps/server/test/planted.test.ts', text: "const zone = 'UTC';" })).toEqual([]);
  });
});

describe('user-facing text in the command line', () => {
  it('flags a prose literal in any command line module', () => {
    expect(
      userTextViolationsOf({
        file: 'tools/cli/src/setup-command.ts',
        text: "function install() { throw new Error('Plugin install failed'); }",
      }),
    ).toEqual([{ file: 'tools/cli/src/setup-command.ts', rule: 'user-text', detail: 'Plugin install failed' }]);
    expect(
      userTextViolationsOf({ file: 'tools/cli/src/progress.ts', text: 'const label = `${count} files are seen`;' }).length,
    ).toBeGreaterThan(0);
    expect(userTextViolationsOf({ file: 'tools/cli/src/constants.ts', text: "export const USAGE = 'usage: akasha whoami';" }).length).toBe(
      1,
    );
  });

  it('does not count an SQL statement literal as user text, and still counts prose that starts with a capital', () => {
    expect(
      userTextViolationsOf({ file: 'tools/cli/src/adapters/observability-adapter.ts', text: "const sql = 'SELECT * FROM spans';" }),
    ).toEqual([]);
    expect(userTextViolationsOf({ file: 'tools/cli/src/setup-command.ts', text: "const label = 'Select a box to continue';" }).length).toBe(
      1,
    );
  });

  it('allows machine tokens, identifiers and catalogue lookups', () => {
    expect(
      userTextViolationsOf({ file: 'tools/cli/src/setup-command.ts', text: "const flag = '--dry-run'; const type = 'string';" }),
    ).toEqual([]);
    expect(
      userTextViolationsOf({ file: 'tools/cli/src/move-command.ts', text: 'const t = outputTemplateOf({ key, locale, values }).text;' }),
    ).toEqual([]);
    expect(userTextViolationsOf({ file: 'tools/cli/src/move-command.ts', text: 'const line = `${status}: ${sourceId}`;' })).toEqual([]);
  });

  it('ignores type literals, test files and markup', () => {
    expect(userTextViolationsOf({ file: 'tools/cli/src/setup-command.ts', text: "type Mode = 'Plugin install failed';" })).toEqual([]);
    expect(
      userTextViolationsOf({ file: 'tools/cli/src/setup-command.test.ts', text: "throw new Error('Plugin install failed');" }),
    ).toEqual([]);
    expect(userTextViolationsOf({ file: 'tools/cli/src/watch-launchd.ts', text: 'const xml = \'<plist version="1.0">\';' })).toEqual([]);
    expect(userTextViolationsOf({ file: 'apps/server/src/setup-command.ts', text: "throw new Error('Plugin install failed');" })).toEqual(
      [],
    );
  });

  it.each(['tools/cli/src/fake-server.ts', 'tools/cli/src/markdown.ts', 'tools/cli/src/watch-launchd.ts'])(
    'exempts no file by name: %s',
    (file) => {
      expect(userTextViolationsOf({ file, text: "const reply = 'Source not found';" }).length).toBe(1);
    },
  );
});

describe('no SQL in the core rule', () => {
  const CORE_FILE = 'libs/core/src/planted.ts';

  it('flags an uppercase SQL keyword in a string or template literal', () => {
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const sql = 'SELECT id FROM sources';" })).toEqual([
      { file: CORE_FILE, rule: 'no-sql-in-core', detail: 'SELECT' },
    ]);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: 'const sql = `INSERT INTO boxes ${columns}`;' }).length).toBe(1);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const sql = 'CREATE TABLE IF NOT EXISTS boxes (id TEXT)';" }).length).toBe(1);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const sql = 'DELETE FROM facts';" }).length).toBe(1);
  });

  it('flags lowercase SQL whose shape is a statement', () => {
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const sql = 'select id from sources where id = ?';" }).length).toBe(1);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const sql = 'update facts set status = ?';" }).length).toBe(1);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const sql = 'with recent as (select 1)';" }).length).toBe(1);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const sql = 'pragma table_info(boxes)';" }).length).toBe(1);
  });

  it('flags a SQL function fragment built in a template, which has no statement keyword', () => {
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const folded = `replace(${column}, 'a', 'b')`;" })).toEqual([
      { file: CORE_FILE, rule: 'no-sql-in-core', detail: 'replace(' },
    ]);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: 'const folded = `trim(lower(${column}))`;' }).length).toBe(1);
  });

  it('does not flag prose that happens to start with a verb', () => {
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const label = 'select a box';" })).toEqual([]);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const label = 'delete the source';" })).toEqual([]);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "const label = 'update the fact';" })).toEqual([]);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: '// TODO: SELECT the boxes\nconst a = 1;' })).toEqual([]);
  });

  it('flags a value import of the SQL driver types and an import of the store package', () => {
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "import { SqlStatement } from './sql-database';" })).toEqual([
      { file: CORE_FILE, rule: 'no-sql-in-core', detail: 'SqlStatement' },
    ]);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: "import { sqlSpendLedger } from '@akasha/store-sqlite';" }).length).toBe(1);
  });

  it('flags a call to prepare on a database, and not a RegExp exec', () => {
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: 'database.prepare(statement).run();' })).toEqual([
      { file: CORE_FILE, rule: 'no-sql-in-core', detail: 'prepare' },
    ]);
    expect(noSqlInCoreViolationsOf({ file: CORE_FILE, text: 'const match = pattern.exec(value);' })).toEqual([]);
  });

  it('is limited to non-test core source', () => {
    expect(noSqlInCoreViolationsOf({ file: 'libs/core/src/planted.test.ts', text: "const sql = 'SELECT 1';" })).toEqual([]);
    expect(noSqlInCoreViolationsOf({ file: 'libs/store-sqlite/src/planted.ts', text: "const sql = 'SELECT 1';" })).toEqual([]);
  });
});

describe('a libs adapter package holds the adapter body rules in every source file', () => {
  const ADAPTER_PACKAGES = ['libs/store-sqlite', 'apps/server'];
  const bodyOf = ({ file, text }: { file: string; text: string }) =>
    adapterPackageBodyViolationsOf({ file, text, constantNames: [], adapterDirectories: ADAPTER_PACKAGES });
  const SAME_PACKAGE_IMPORT = "import { boxScopeConditionSql } from './box-scope-sql';";
  const OTHER_PACKAGE_IMPORT = "import { retryOf } from '../../client/src/retry-fetcher';";

  it('does not count an import between files of the same adapter package', () => {
    expect(bodyOf({ file: 'libs/store-sqlite/src/planted.ts', text: SAME_PACKAGE_IMPORT })).toEqual([]);
  });

  it('flags a runtime import of code from another package outside src/adapters', () => {
    expect(bodyOf({ file: 'libs/store-sqlite/src/planted.ts', text: OTHER_PACKAGE_IMPORT })).toEqual([
      expect.objectContaining({ file: 'libs/store-sqlite/src/planted.ts', rule: 'adapter-package-body' }),
    ]);
  });

  it('allows type-only imports and constants, as in an adapter', () => {
    expect(bodyOf({ file: 'libs/store-sqlite/src/planted.ts', text: "import type { Clock } from '../../client/src/ports';" })).toEqual([]);
  });

  it('is limited to libs adapter packages, non-test source outside the adapters folder', () => {
    expect(bodyOf({ file: 'libs/core/src/planted.ts', text: OTHER_PACKAGE_IMPORT })).toEqual([]);
    expect(bodyOf({ file: 'apps/server/src/planted.ts', text: OTHER_PACKAGE_IMPORT })).toEqual([]);
    expect(bodyOf({ file: 'libs/store-sqlite/test/planted.test.ts', text: OTHER_PACKAGE_IMPORT })).toEqual([]);
    expect(bodyOf({ file: 'libs/store-sqlite/src/adapters/planted.ts', text: OTHER_PACKAGE_IMPORT })).toEqual([]);
  });
});

describe('adapter files make no state transition', () => {
  const ADAPTER_FILE = 'apps/media-container/src/adapters/planted.ts';

  it('flags an assignment of an enum member to a property in an adapter', () => {
    expect(adapterTransitionViolationsOf({ file: ADAPTER_FILE, text: 'state.status = PreparationStatus.Running;' })).toEqual([
      { file: ADAPTER_FILE, rule: 'adapter-transition', detail: 'status' },
    ]);
  });

  it('allows an assignment of a value, a variable or a call, and a comparison with an enum member', () => {
    expect(adapterTransitionViolationsOf({ file: ADAPTER_FILE, text: 'state.status = next;' })).toEqual([]);
    expect(adapterTransitionViolationsOf({ file: ADAPTER_FILE, text: 'state.count = 1;' })).toEqual([]);
    expect(adapterTransitionViolationsOf({ file: ADAPTER_FILE, text: 'state.status = statusOf();' })).toEqual([]);
    expect(adapterTransitionViolationsOf({ file: ADAPTER_FILE, text: 'if (state.status === PreparationStatus.Idle) run();' })).toEqual([]);
  });

  it('is limited to adapter source files', () => {
    expect(
      adapterTransitionViolationsOf({
        file: 'apps/media-container/src/preparation-machine.ts',
        text: 'state.status = PreparationStatus.Running;',
      }),
    ).toEqual([]);
    expect(
      adapterTransitionViolationsOf({
        file: 'apps/media-container/src/adapters/planted.test.ts',
        text: 'state.status = PreparationStatus.Running;',
      }),
    ).toEqual([]);
  });
});

describe('adapter bodies hold no policy loop', () => {
  const ADAPTER_FILE = 'tools/cli/src/adapters/planted.ts';

  it('flags a while, do or plain for loop in an adapter', () => {
    expect(adapterPolicyViolationsOf({ file: ADAPTER_FILE, text: 'while (ready()) await step();' })).toEqual([
      { file: ADAPTER_FILE, rule: 'adapter-policy', detail: 'while' },
    ]);
    expect(
      adapterPolicyViolationsOf({
        file: ADAPTER_FILE,
        text: 'export const kind = (status: number) => (status === 429 ? ProviderFailureKind.RateLimited : ProviderFailureKind.Rejected);',
      }),
    ).toEqual([
      { file: ADAPTER_FILE, rule: 'adapter-policy', detail: 'failure classification' },
      { file: ADAPTER_FILE, rule: 'adapter-policy', detail: 'failure classification' },
    ]);
    expect(adapterPolicyViolationsOf({ file: ADAPTER_FILE, text: 'export const verdict = VerificationVerdictStatus.Failed;' }).length).toBe(
      1,
    );
    expect(adapterPolicyViolationsOf({ file: ADAPTER_FILE, text: 'do { await step(); } while (ready());' }).length).toBe(1);
    expect(adapterPolicyViolationsOf({ file: ADAPTER_FILE, text: 'for (let index = 0; index < 3; index += 1) step(index);' }).length).toBe(
      1,
    );
  });

  it('allows a for await over a stream, which is I/O, and a call to another function', () => {
    expect(adapterPolicyViolationsOf({ file: ADAPTER_FILE, text: 'for await (const chunk of request) chunks.push(chunk);' })).toEqual([]);
    expect(adapterPolicyViolationsOf({ file: ADAPTER_FILE, text: 'async function read() { return readAll(); }' })).toEqual([]);
  });

  it('is limited to adapter source files', () => {
    expect(adapterPolicyViolationsOf({ file: 'libs/core/src/planted.ts', text: 'while (ready()) await step();' })).toEqual([]);
    expect(adapterPolicyViolationsOf({ file: 'tools/cli/src/adapters/planted.test.ts', text: 'while (ready()) await step();' })).toEqual(
      [],
    );
  });
});

describe('SQL inventory by storage PR', () => {
  it('names the storage PR that removes a core SQL module, and the schema PR for a schema', () => {
    expect(storagePrLabelOf({ file: 'libs/core/src/graph-writes.ts' })).toBe('PR 4');
    expect(storagePrLabelOf({ file: 'libs/core/src/boxes-schema.ts' })).toBe('PR 9');
    expect(storagePrLabelOf({ file: 'libs/core/src/schema-migrations.ts' })).toBe('PR 9');
    expect(storagePrLabelOf({ file: 'libs/core/src/brand-new-statements.ts' })).toBe('unassigned');
  });

  it('gives every SQL-bearing core module a storage PR', async () => {
    const unassigned = (await coreSqlViolationsOf({ root: REPOSITORY_ROOT, fileSystem })).filter(
      ({ file }) => storagePrLabelOf({ file }) === 'unassigned',
    );
    expect(unassigned).toEqual([]);
  });

  it('prints the sites of each storage PR and the total', () => {
    const sqlText = "const sql = 'SELECT 1';";
    const violations = [
      ...noSqlInCoreViolationsOf({ file: 'libs/core/src/graph-writes.ts', text: sqlText }),
      ...noSqlInCoreViolationsOf({ file: 'libs/core/src/graph-writes.ts', text: sqlText }),
      ...noSqlInCoreViolationsOf({ file: 'libs/core/src/brand-new-statements.ts', text: sqlText }),
    ];
    expect(sqlInventoryTableOf({ violations }).split('\n')).toEqual([
      'storage PR     sites',
      `${'PR 2'.padEnd(12)}${'0'.padStart(6)}`,
      `${'PR 3'.padEnd(12)}${'0'.padStart(6)}`,
      `${'PR 4'.padEnd(12)}${'2'.padStart(6)}`,
      `${'PR 5'.padEnd(12)}${'0'.padStart(6)}`,
      `${'PR 6'.padEnd(12)}${'0'.padStart(6)}`,
      `${'PR 7'.padEnd(12)}${'0'.padStart(6)}`,
      `${'PR 8'.padEnd(12)}${'0'.padStart(6)}`,
      `${'PR 9'.padEnd(12)}${'0'.padStart(6)}`,
      `${'PR 10'.padEnd(12)}${'0'.padStart(6)}`,
      `${'unassigned'.padEnd(12)}${'1'.padStart(6)}`,
      `${'total'.padEnd(12)}${'3'.padStart(6)}`,
    ]);
  });
});

describe('exemptions per rule', () => {
  it('never exempts a libs/core file from forbidden APIs by its filename', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'libs/core/src/clock-adapter.ts',
        text: 'const at = Date.now();',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      forbiddenApiViolationsOf({
        file: 'libs/core/src/planted-client.ts',
        text: "await fetch('https://example.com');",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('keeps brain-store and the CLI entry point out of the forbidden-API exemption', () => {
    expect(
      forbiddenApiViolationsOf({
        file: 'apps/server/src/brain-store.ts',
        text: 'const at = Date.now();',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      forbiddenApiViolationsOf({
        file: 'apps/server/src/brain-store.ts',
        text: "await fetch('https://example.com');",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      forbiddenApiViolationsOf({ file: 'tools/cli/src/main.ts', text: 'const at = Date.now();', compositionRoots: TEST_COMPOSITION_ROOTS })
        .length,
    ).toBe(1);
  });

  it('lets only the CLI entry point import an adapter outside the composition roots', () => {
    const text = "import { estimateVerifyUsd } from './import-cost-adapter';";
    expect(processorImportViolationsOf({ file: 'tools/cli/src/main.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual([]);
    expect(
      processorImportViolationsOf({ file: 'apps/server/src/brain-store.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });
});

describe('adapter files', () => {
  it('applies the export rule to every file of an adapters folder, not only the adapter-named ones', () => {
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/adapters/planted-store.ts',
        text: 'export const rate = () => 0.2;',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(1);
  });

  it('lets a package entry in an adapters folder re-export its adapters without declaring a runtime export', () => {
    const file = 'apps/server/src/adapters/client-adapters.ts';
    const text = "export { oauthClientOf } from './oauth-client';";
    expect(adapterFileViolationsOf({ file, text, adapterDirectories: ADAPTER_DIRECTORIES, packageEntries: [file] })).toEqual([]);
    expect(adapterFileViolationsOf({ file, text, adapterDirectories: ADAPTER_DIRECTORIES }).length).toBe(1);
  });

  it('skips the test files of an adapters folder', () => {
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/test/adapters/planted.test.ts',
        text: 'export const RATE = 0.2;',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
  });

  it('flags an adapter function that does not return a port declared outside adapters', () => {
    expect(
      adapterPortViolationsOf({
        file: 'apps/server/src/adapters/planted-store.ts',
        text: 'export function plantedOf(): number { return 1; }',
        domainPortNames: ['PlantedPort'],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(1);
  });

  it('allows an adapter factory that returns a port, also inside a Promise', () => {
    const text =
      'export function plantedOf(): PlantedPort { return { run: async () => 1 }; }\nexport async function asyncOf(): Promise<PlantedPort> { return plantedOf(); }';
    expect(
      adapterPortViolationsOf({
        file: 'apps/server/src/adapters/planted-store.ts',
        text,
        domainPortNames: ['PlantedPort'],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
  });

  it('allows a system function named after its port, such as systemPause for Pause', () => {
    expect(
      adapterPortViolationsOf({
        file: 'apps/server/src/adapters/pause-adapter.ts',
        text: 'export function systemPause({ milliseconds }: { milliseconds: number }): Promise<void> { return Promise.resolve(); }',
        domainPortNames: ['Pause'],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
  });

  it('flags an adapter class that does not implement a port, and allows one that does', () => {
    expect(
      adapterPortViolationsOf({
        file: 'apps/server/src/adapters/planted-store.ts',
        text: 'export class Planted {}',
        domainPortNames: ['PlantedPort'],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(1);
    expect(
      adapterPortViolationsOf({
        file: 'apps/server/src/adapters/planted-store.ts',
        text: 'export class Planted implements PlantedPort {}',
        domainPortNames: ['PlantedPort'],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
  });

  it('ignores files outside an adapters folder for the port rule', () => {
    expect(
      adapterPortViolationsOf({
        file: 'apps/server/src/planted-store.ts',
        text: 'export function plantedOf(): number { return 1; }',
        domainPortNames: [],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
  });

  it('flags an adapter file under libs/core', () => {
    expect(
      adapterFileViolationsOf({
        file: 'libs/core/src/planted-adapter.ts',
        text: 'export function plantedOf() {}',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(1);
  });

  it('flags an adapter file outside apps, tools and the adapter package', () => {
    expect(
      adapterFileViolationsOf({
        file: 'libs/client/src/planted-adapter.ts',
        text: 'export function plantedOf() {}',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(1);
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/planted-adapter.ts',
        text: 'export function plantedOf() {}',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
    expect(
      adapterFileViolationsOf({
        file: 'libs/jev-client/src/adapters/planted-adapter.ts',
        text: 'export function plantedOf() {}',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
  });

  it('allows an adapter file exporting a template that interpolates only imported constants', () => {
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/adapters/planted-adapter.ts',
        text: "import { LIMIT } from './constants';\nexport const label = `${LIMIT} items`;",
        adapterDirectories: ADAPTER_DIRECTORIES,
        constantNames: ['LIMIT'],
      }),
    ).toEqual([]);
  });

  it('allows an adapter file exporting a template that interpolates a local constant', () => {
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/adapters/planted-adapter.ts',
        text: 'const LIMIT = 3;\nexport const label = `${LIMIT} items`;',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
  });

  it('flags an adapter file exporting a template that calls a function', () => {
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/adapters/planted-adapter.ts',
        text: "import { makeLabel } from './labels';\nexport const label = `${makeLabel()} items`;",
        adapterDirectories: ADAPTER_DIRECTORIES,
        constantNames: ['LIMIT'],
      }).length,
    ).toBe(1);
  });

  it('flags an adapter file that exports a runtime value, not only constants', () => {
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/planted-adapter.ts',
        text: 'export const planted = () => 1;',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(1);
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/planted-adapter.ts',
        text: 'export enum Planted { A = "a" }',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(0);
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/planted-adapter.ts',
        text: 'export const planted = 1;',
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(0);
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/planted-adapter.ts',
        text: "export { runJev } from '@akasha/jev-client';",
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(1);
  });

  it('allows an adapter file that exports only factory functions and types', () => {
    const text = 'export type PlantedOptions = { url: string };\nexport function plantedOf({ url }: PlantedOptions) { return url; }';
    expect(adapterFileViolationsOf({ file: 'apps/server/src/planted-adapter.ts', text, adapterDirectories: ADAPTER_DIRECTORIES })).toEqual(
      [],
    );
  });
});

describe('adapter helpers shared only among siblings', () => {
  const HELPER_FILE = 'apps/server/src/adapters/whatever.ts';
  const HELPER_TEXT = 'export function computeTotal() {\n  return 1;\n}';

  it('flags a helper of an adapters file that business code imports', () => {
    const sources = [
      { file: HELPER_FILE, text: HELPER_TEXT },
      { file: 'apps/server/src/business.ts', text: "import { computeTotal } from './adapters/whatever';" },
    ];
    expect(helperImportViolationsOf({ sources, domainPortNames: [] }).length).toBe(1);
  });

  it('allows a helper that only a sibling adapters file imports', () => {
    const sources = [
      { file: HELPER_FILE, text: HELPER_TEXT },
      { file: 'apps/server/src/adapters/caller.ts', text: "import { computeTotal } from './whatever';" },
    ];
    expect(helperImportViolationsOf({ sources, domainPortNames: [] })).toEqual([]);
  });

  it('exempts a sibling-only helper from the export rule', () => {
    expect(
      adapterFileViolationsOf({
        file: 'apps/server/src/adapters/planted.ts',
        text: 'export const rate = () => 0.2;',
        adapterDirectories: ADAPTER_DIRECTORIES,
        siblingHelperNames: ['rate'],
      }),
    ).toEqual([]);
  });
});

describe('node shims', () => {
  it.each(['apps/server/scripts/planted-shim.ts', 'apps/server/e2e/planted-shim.ts'])(
    'flags setTimeout in %s, which must go through a port',
    (file) => {
      expect(forbiddenApiViolationsOf({ file, text: 'setTimeout(run, 10);', compositionRoots: TEST_COMPOSITION_ROOTS }).length).toBe(1);
    },
  );

  it.each(['apps/server/scripts/adapters/planted-shim.ts', 'apps/server/e2e/adapters/planted-shim.ts'])(
    'flags an export that is not a port factory in %s',
    (file) => {
      expect(
        adapterPortViolationsOf({
          file,
          text: 'export function plantedOf(): number { return 1; }',
          domainPortNames: ['Pause'],
          adapterDirectories: ADAPTER_DIRECTORIES,
        }).length,
      ).toBe(1);
    },
  );

  it('allows a shim export that returns a port', () => {
    expect(
      adapterPortViolationsOf({
        file: 'apps/server/scripts/adapters/planted-shim.ts',
        text: 'export function pauseOf(): Pause { return async () => undefined; }',
        domainPortNames: ['Pause'],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
  });

  it('leaves non-enforced adapter folders out of the port rule', () => {
    expect(
      adapterPortViolationsOf({
        file: 'tools/e2e/src/adapters/planted-shim.ts',
        text: 'export function plantedOf(): number { return 1; }',
        domainPortNames: ['Pause'],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }),
    ).toEqual([]);
  });

  it('enforces the port rule in the tools and media-container adapter folders', () => {
    expect(
      adapterPortViolationsOf({
        file: 'tools/cli/src/adapters/planted-shim.ts',
        text: 'export function plantedOf(): number { return 1; }',
        domainPortNames: ['Pause'],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(1);
    expect(
      adapterPortViolationsOf({
        file: 'apps/media-container/e2e/adapters/planted-shim.ts',
        text: 'export function plantedOf(): number { return 1; }',
        domainPortNames: ['Pause'],
        adapterDirectories: ADAPTER_DIRECTORIES,
      }).length,
    ).toBe(1);
  });
});

describe('source scan', () => {
  it('includes the test files in the repository scan', async () => {
    expect(await sourceFilesOf({ root: REPOSITORY_ROOT, fileSystem })).toContain('tools/architecture/test/architecture.test.ts');
  });
});

describe('environment binding rule', () => {
  it.each([
    ['NodeJS.ProcessEnv', 'export function read(env: NodeJS.ProcessEnv) {}'],
    ['Cloudflare.Env', 'export function read(env: Cloudflare.Env) {}'],
    ['Env', 'export function read(env: Env) {}'],
  ])('flags a parameter typed %s outside the composition root and the adapters', (_name, text) => {
    expect(environmentViolationsOf({ file: 'apps/server/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length).toBe(1);
  });

  it('allows the whole environment in the composition root and in an adapter', () => {
    const text = 'export function read(env: Cloudflare.Env) {}';
    expect(environmentViolationsOf({ file: 'apps/server/src/index.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual([]);
    expect(
      environmentViolationsOf({
        file: 'apps/server/src/adapters/media-blob-adapter.ts',
        text,
        adapterDirectories: ADAPTER_DIRECTORIES,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('allows a parameter typed with one binding', () => {
    expect(
      environmentViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: 'export function read(bucket: R2Bucket) {}',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });
});

describe('cast, fallback and patch rules', () => {
  it('flags a double cast through unknown in apps and libs source', () => {
    const text = 'const body = payload as unknown as Body;';
    expect(castViolationsOf({ file: 'apps/server/src/planted.ts', text })).toEqual([
      { file: 'apps/server/src/planted.ts', rule: Rule.Cast, detail: 'as unknown as' },
    ]);
    expect(castViolationsOf({ file: 'libs/client/src/planted.ts', text }).length).toBe(1);
  });

  it('allows a single cast, and a double cast in tools and tests', () => {
    expect(castViolationsOf({ file: 'apps/server/src/planted.ts', text: 'const body = payload as Body;' })).toEqual([]);
    expect(castViolationsOf({ file: 'tools/cli/src/move-command.ts', text: 'const body = payload as unknown as Body;' })).toEqual([]);
    expect(castViolationsOf({ file: 'apps/server/src/planted.test.ts', text: 'const body = payload as unknown as Body;' })).toEqual([]);
  });

  it.each(["''", '0', '[]', '{}'])('flags a nullish fallback to the literal %s', (literal) => {
    const text = `const label = value ?? ${literal};`;
    expect(fallbackViolationsOf({ file: 'libs/core/src/planted.ts', text })).toEqual([
      { file: 'libs/core/src/planted.ts', rule: Rule.Fallback, detail: literal },
    ]);
  });

  it('allows a nullish fallback to a named value', () => {
    expect(fallbackViolationsOf({ file: 'apps/server/src/planted.ts', text: 'const root = path ?? Route.Root;' })).toEqual([]);
  });

  it('flags an assignment to registerTool and allows a call to it', () => {
    expect(patchViolationsOf({ file: 'apps/server/src/planted.ts', text: 'server.registerTool = register;' })).toEqual([
      { file: 'apps/server/src/planted.ts', rule: Rule.Patch, detail: 'registerTool' },
    ]);
    expect(patchViolationsOf({ file: 'apps/server/src/planted.ts', text: 'server.registerTool(name, spec);' })).toEqual([]);
  });

  it('flags a graph edge read that does not pass the ignored chunk kinds, and allows one that does', () => {
    const file = 'apps/server/src/planted.ts';
    expect(graphEdgeReadViolationsOf({ file, text: 'await graph.neighborEdges({ entityId, boxId });' })).toEqual([
      { file, rule: Rule.GraphEdgeRead, detail: 'neighborEdges' },
    ]);
    expect(graphEdgeReadViolationsOf({ file, text: 'await graph.edgesBetween({ ignoredChunkKinds: [] });' })).toEqual([
      { file, rule: Rule.GraphEdgeRead, detail: 'edgesBetween' },
    ]);
    expect(
      graphEdgeReadViolationsOf({
        file,
        text: 'await graph.reachedPath({ visibility: visibleOriginPolicyOf({ ignoredChunkKinds: kinds }) });',
      }),
    ).toEqual([]);
    expect(graphEdgeReadViolationsOf({ file, text: 'await graph.neighborEdges({ entityId, visibility });' })).toEqual([]);
    expect(graphEdgeReadViolationsOf({ file: 'apps/server/test/planted.test.ts', text: 'graph.edgesByIds({});' })).toEqual([]);
  });
});

describe('port shadow rule', () => {
  it.each([
    ['type', 'export type Pause = { wait: () => void };'],
    ['interface', 'export interface Pause { wait: () => void }'],
    ['class', 'export class Pause {}'],
  ])('flags an exported %s named like a core port outside libs/core', (_kind, text) => {
    expect(portShadowViolationsOf({ file: 'libs/client/src/planted.ts', text, portNames: ['Pause'] })).toEqual([
      { file: 'libs/client/src/planted.ts', rule: Rule.PortShadow, detail: 'Pause' },
    ]);
  });

  it('allows the port in libs/core, a name that is not a port, and an unexported type', () => {
    const text = 'export type Pause = { wait: () => void };';
    expect(portShadowViolationsOf({ file: 'libs/core/src/pause.ts', text, portNames: ['Pause'] })).toEqual([]);
    expect(portShadowViolationsOf({ file: 'libs/client/src/planted.ts', text, portNames: ['Clock'] })).toEqual([]);
    expect(portShadowViolationsOf({ file: 'libs/client/src/planted.ts', text: 'type Pause = {};', portNames: ['Pause'] })).toEqual([]);
  });

  it('finds a port as a core exported type that has a system implementation', () => {
    const sources = [
      { file: 'libs/core/src/pause.ts', text: 'export type Pause = { wait: () => void };\nexport type Shape = { width: number };' },
      { file: 'apps/server/src/adapters/pause-adapter.ts', text: 'export const systemPause: Pause = { wait: () => undefined };' },
    ];
    expect(portNamesOf({ sources })).toEqual(['Pause']);
  });
});

describe('adapter folder import rule', () => {
  it('allows an adapters folder module imported from an esbuild entry point, but not from another file of the same folder', () => {
    const manifests = [{ file: 'tools/cli/package.json', text: '{}' }];
    const sourceFiles = [
      {
        file: 'tools/cli/docker/run-matrix.ts',
        text: "build({ entryPoints: [join(DOCKER_DIRECTORY, 'scenarios.ts')], bundle: true });",
      },
    ];
    const compositionRoots = compositionRootsOf({ manifests, wranglerConfigs: [], sourceFiles });
    const text = "import { nodeEnvironmentOf } from '../src/adapters/node-adapters';";
    expect(adapterFolderImportViolationsOf({ file: 'tools/cli/docker/scenarios.ts', text, compositionRoots })).toEqual([]);
    expect(adapterFolderImportViolationsOf({ file: 'tools/cli/docker/groups.ts', text, compositionRoots }).length).toBe(1);
  });

  it('flags a module of an adapters folder imported from business code, whatever its name', () => {
    const text = "import { lockSession } from './adapters/session-lock';";
    expect(
      adapterFolderImportViolationsOf({ file: 'apps/server/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('flags a types file of an adapters folder imported from business code', () => {
    const text = "import type { OwnerRow } from './adapters/types/d1-directory-store.types';";
    expect(
      adapterFolderImportViolationsOf({ file: 'apps/server/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('flags a module of an adapters folder imported from a library', () => {
    const text = "import { lockSession } from './adapters/session-lock';";
    expect(
      adapterFolderImportViolationsOf({ file: 'libs/client/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('allows an adapters folder module imported from the composition root or from inside an adapters folder', () => {
    const text = "import { lockSession } from './adapters/session-lock';";
    expect(adapterFolderImportViolationsOf({ file: 'apps/server/src/index.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual(
      [],
    );
    expect(
      adapterFolderImportViolationsOf({
        file: 'apps/server/src/adapters/planted-adapter.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      adapterFolderImportViolationsOf({
        file: 'apps/server/test/adapters/session-lock.test.ts',
        text: "import { lockSession } from '../../src/adapters/session-lock';",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('counts a test or a test helper outside an adapters folder that imports an adapters folder module', () => {
    const text = "import { lockSession } from '../src/adapters/session-lock';";
    [
      'apps/server/test/session-helper.ts',
      'apps/server/test/session-lock.test.ts',
      'apps/server/test/session-lock.contract.test.ts',
    ].forEach((file) => {
      expect(adapterFolderImportViolationsOf({ file, text, compositionRoots: TEST_COMPOSITION_ROOTS }).length).toBe(1);
    });
  });

  it('allows a package entry that only re-exports its adapters, and flags one that mixes in logic', () => {
    const packageEntries = ['libs/client/src/index.ts'];
    const reexportOnly = "export * from './adapters/protocol-client';\nexport { oauthClient } from './adapters/oauth-client';";
    expect(
      adapterFolderImportViolationsOf({
        file: 'libs/client/src/index.ts',
        text: reexportOnly,
        compositionRoots: TEST_COMPOSITION_ROOTS,
        packageEntries,
      }),
    ).toEqual([]);
    const withLogic = "export const version = 1;\nexport * from './adapters/protocol-client';";
    expect(
      adapterFolderImportViolationsOf({
        file: 'libs/client/src/index.ts',
        text: withLogic,
        compositionRoots: TEST_COMPOSITION_ROOTS,
        packageEntries,
      }).length,
    ).toBe(1);
  });

  it('flags a re-export barrel that is not a package entry', () => {
    const text = "export * from './adapters/protocol-client';";
    expect(
      adapterFolderImportViolationsOf({ file: 'libs/client/src/barrel.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('allows a module outside an adapters folder', () => {
    const text = "import { lockSession } from './session-lock';";
    expect(adapterFolderImportViolationsOf({ file: 'apps/server/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual(
      [],
    );
  });
});

describe('processor host registry', () => {
  it('ignores an import written inside a test fixture string', () => {
    const text = 'const fixture = "import { x } from \'@akasha/jev-client\';";';
    expect(importViolationsOf({ file: 'libs/core/test/planted.test.ts', text })).toEqual([]);
  });

  it('flags a registered host that is not a dotted hostname', () => {
    expect(hostRegistryViolationsOf({ hosts: ['api.typesafe.ai', 'container', 'bad host'] }).map(({ detail }) => detail)).toEqual([
      'container',
      'bad host',
    ]);
  });
});

describe('adapter role', () => {
  it('gives no exemption to an adapter-named file in a library that does not declare the role', () => {
    const text = 'const at = Date.now();';
    expect(
      forbiddenApiViolationsOf({
        file: 'libs/new-lib/src/planted-adapter.ts',
        text,
        adapterDirectories: ['libs/store-sqlite'],
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('exempts an adapter-named file in a library that declares the role', () => {
    const text = 'const at = Date.now();';
    expect(
      forbiddenApiViolationsOf({
        file: 'libs/store-sqlite/src/adapters/planted-adapter.ts',
        text,
        adapterDirectories: ['libs/store-sqlite'],
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('never exempts libs/core, even when it declares the role', () => {
    const text = 'const at = Date.now();';
    expect(
      forbiddenApiViolationsOf({
        file: 'libs/core/src/planted-adapter.ts',
        text,
        adapterDirectories: ['libs/core'],
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('flags an adapter-named file placed in a library that does not declare the role', () => {
    expect(
      adapterFileViolationsOf({
        file: 'libs/new-lib/src/planted-adapter.ts',
        text: 'export function plantedOf() {}',
        adapterDirectories: [],
      }).length,
    ).toBe(1);
  });

  it('reads the adapter directories from the manifests that declare the role', () => {
    const manifests = [
      { file: 'libs/store-sqlite/package.json', text: '{ "akasha": { "role": "adapter" } }' },
      { file: 'libs/processors/package.json', text: '{ "name": "@akasha/processors" }' },
    ];
    expect(adapterDirectoriesOf({ manifests })).toEqual(['libs/store-sqlite']);
  });

  it('flags libs/core declaring the adapter role, and allows other packages to declare it', () => {
    expect(packageRoleViolationsOf({ file: 'libs/core/package.json', text: '{ "akasha": { "role": "adapter" } }' }).length).toBe(1);
    expect(packageRoleViolationsOf({ file: 'libs/store-sqlite/package.json', text: '{ "akasha": { "role": "adapter" } }' })).toEqual([]);
  });
});

describe('cli composition root', () => {
  it('may reference the system clock, since main.ts wires the ports for the whole CLI', () => {
    const text = 'const clock = systemClock.now;';
    expect(
      systemDefaultViolationsOf({
        file: 'tools/cli/src/main.ts',
        text,
        systemNames: ['systemClock'],
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('still flags the system clock in a non-root CLI module', () => {
    const text = 'const clock = systemClock.now;';
    expect(
      systemDefaultViolationsOf({
        file: 'tools/cli/src/progress.ts',
        text,
        systemNames: ['systemClock'],
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toHaveLength(1);
  });
});

describe('statement import rule', () => {
  it('flags an app importing a statement builder from the store, type-only or not', () => {
    const text = "import { intakeStatements, type insertFactStatements } from '@akasha/store-sqlite';";
    expect(statementImportViolationsOf({ file: 'apps/server/test/planted.ts', text }).map(({ detail }) => detail)).toEqual([
      '@akasha/store-sqlite intakeStatements',
      '@akasha/store-sqlite insertFactStatements',
    ]);
  });

  it('allows an app to import a repository factory or an operation from the store', () => {
    const text = "import { sqlIntakeRepository, sqlUnitOfWork } from '@akasha/store-sqlite';";
    expect(statementImportViolationsOf({ file: 'apps/server/test/planted.ts', text })).toEqual([]);
  });

  it('allows an adapter to import a statement type, since it implements the port', () => {
    const text = "import type { SqlStatement } from '@akasha/store-sqlite';";
    expect(statementImportViolationsOf({ file: 'apps/server/src/adapters/d1-sql-database.ts', text })).toEqual([]);
  });

  it('allows an adapter to import a statement type written with the type keyword', () => {
    const text = "import { type SqlStatement } from '@akasha/store-sqlite';";
    expect(statementImportViolationsOf({ file: 'apps/server/scripts/adapters/rehearsal-files-adapters.ts', text })).toEqual([]);
  });

  it('refuses an adapter that imports a statement builder as a value', () => {
    const text = "import { intakeStatements } from '@akasha/store-sqlite';";
    expect(
      statementImportViolationsOf({ file: 'apps/server/src/adapters/durable-sql-database.ts', text }).map(({ detail }) => detail),
    ).toEqual(['@akasha/store-sqlite intakeStatements']);
  });

  it('refuses a statement type imported outside an adapter', () => {
    const text = "import type { SqlStatement } from '@akasha/store-sqlite';";
    expect(statementImportViolationsOf({ file: 'apps/server/src/brain-core.ts', text }).map(({ detail }) => detail)).toEqual([
      '@akasha/store-sqlite SqlStatement',
    ]);
  });

  it('does not check libs, which own the statements', () => {
    const text = "import { intakeStatements } from '@akasha/store-sqlite';";
    expect(statementImportViolationsOf({ file: 'libs/store-sqlite/test/planted.ts', text })).toEqual([]);
  });
});

describe('the repository', () => {
  let violations: Report;

  beforeAll(async () => {
    violations = await checkRepository({ root: REPOSITORY_ROOT, fileSystem });
  }, REPOSITORY_CHECK_TIMEOUT_MILLISECONDS);

  it('has no import or forbidden-API violation outside the allow-list', () => {
    expect(keysOf({ violations: violations.unallowed })).toEqual([]);
  });

  it('has no system default outside the composition root', () => {
    expect(keysOf({ violations: violations.unallowed.filter(({ rule }) => rule === Rule.SystemDefault) })).toEqual([]);
  });

  it('has no prompt outside a prompt file', () => {
    expect(keysOf({ violations: violations.unallowed.filter(({ rule }) => rule === Rule.PromptFile) })).toEqual([]);
  });

  it('has no statement builder imported into an app', () => {
    expect(keysOf({ violations: violations.unallowed.filter(({ rule }) => rule === Rule.StatementImport) })).toEqual([]);
  });

  it('has no SQL clock read outside the allow-list', () => {
    expect(keysOf({ violations: violations.unallowed.filter(({ rule }) => rule === Rule.SqlNow) })).toEqual([]);
  });

  it('keeps every allow-list entry tied to a violation that still exists', () => {
    expect(violations.staleEntries).toEqual([]);
  });

  it('adds no allow-list entry over the merge base, unless its ADR is new in this change', async () => {
    const baseCommit = baseCommitOf();
    const renamedPaths = renamedPathsOf({ baseCommit });
    const baseEntries = (JSON.parse(gitOf({ args: ['show', `${baseCommit}:${ALLOW_LIST_RELATIVE_PATH}`] })) as AllowEntry[]).map((entry) =>
      movedEntryOf({ entry, renamedPaths }),
    );
    const baseAdrFiles = gitOf({ args: ['ls-tree', '--name-only', baseCommit, `${ADR_RELATIVE_DIRECTORY}/`] })
      .trim()
      .split('\n')
      .map((path) => path.slice(path.lastIndexOf('/') + 1));
    const currentEntries = JSON.parse(await repositoryTextOf({ path: ALLOW_LIST_PATH })) as AllowEntry[];
    const newAdrNumbers = (await fileSystem.listNames({ path: ADR_DIRECTORY }))
      .filter((name) => !baseAdrFiles.includes(name))
      .map(adrNumberOf);
    expect(unapprovedEntriesOf({ baseEntries, currentEntries, newAdrNumbers })).toEqual([]);
  });

  it('names the regeneration command when a ratchet count is stale', () => {
    const staleEntry = { file: 'apps/server/src/brain-store.ts', rule: 'import', owner: 'T', count: 1 };
    expect(failureMessageOf(() => expectNoStaleRatchet({ ratchetStale: [staleEntry] }))).toContain('npm run ratchet');
  });

  it('keeps every ratchet entry at the count it has now, so a resolved violation leaves the list', () => {
    expectNoStaleRatchet({ ratchetStale: violations.ratchetStale });
  });

  it('tags every ratchet entry with the owner of its path', async () => {
    const ratchet = JSON.parse(await repositoryTextOf({ path: RATCHET_PATH })) as { file: string; owner: string }[];
    expect(ratchet.filter(({ file, owner }) => ratchetOwnerOf({ file }) !== owner)).toEqual([]);
  });

  it('raises no ratchet count over the merge base', async () => {
    const baseCommit = baseCommitOf();
    const renamedPaths = renamedPathsOf({ baseCommit });
    const currentEntries = JSON.parse(await repositoryTextOf({ path: RATCHET_PATH })) as RatchetEntryFile[];
    const baseHasRatchet = gitOf({ args: ['ls-tree', '--name-only', baseCommit, RATCHET_RELATIVE_PATH] }).trim() !== '';
    if (!baseHasRatchet) return;
    const baseEntries = JSON.parse(gitOf({ args: ['show', `${baseCommit}:${RATCHET_RELATIVE_PATH}`] })) as RatchetEntryFile[];
    expect(
      raisedRatchetEntriesOf({ baseEntries: baseEntries.map((entry) => movedRatchetEntryOf({ entry, renamedPaths })), currentEntries }),
    ).toEqual([]);
  });

  it('gives every allow-list entry an ADR that exists', async () => {
    const allowList = JSON.parse(await repositoryTextOf({ path: ALLOW_LIST_PATH })) as { adr: string }[];
    const adrNames = await fileSystem.listNames({ path: ADR_DIRECTORY });
    const missing = allowList.filter(({ adr }) => !existsAdr({ adr, adrNames }));
    expect(missing).toEqual([]);
  });
});

function failureMessageOf(assertion: () => void): string {
  try {
    assertion();
    return '';
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}

function expectNoStaleRatchet({ ratchetStale }: { ratchetStale: { file: string; rule: string; owner: string; count: number }[] }): void {
  expect(ratchetStale, RATCHET_STALE_MESSAGE).toEqual([]);
}

function gitOf({ args }: { args: string[] }): string {
  return execFileSync('git', args, { cwd: REPOSITORY_ROOT, encoding: 'utf8' });
}

function baseBranchOf(): string {
  const baseRef = process.env.GITHUB_BASE_REF;
  if (baseRef === undefined || baseRef === '') return MAIN_BRANCH;
  return baseRef;
}

function refExists({ ref }: { ref: string }): boolean {
  try {
    gitOf({ args: ['rev-parse', '--verify', '--quiet', ref] });
    return true;
  } catch {
    return false;
  }
}

function mergeHeadOf(): string | null {
  if (!refExists({ ref: MERGE_HEAD_REF })) return null;
  return gitOf({ args: ['rev-parse', MERGE_HEAD_REF] }).trim();
}

function mergeBaseArgsOf({ mergeHead, baseRef }: { mergeHead: string | null; baseRef: string }): string[] {
  if (mergeHead === null) return ['merge-base', 'HEAD', baseRef];
  return ['merge-base', mergeHead, baseRef];
}

function baseCommitOf(): string {
  const baseBranch = baseBranchOf();
  const baseRef = `origin/${baseBranch}`;
  if (!refExists({ ref: baseRef })) gitOf({ args: ['fetch', '--no-tags', 'origin', baseBranch] });
  if (!refExists({ ref: baseRef })) throw new Error(`The base ${baseRef} is missing; fetch it with: git fetch origin ${baseBranch}`);
  return gitOf({ args: mergeBaseArgsOf({ mergeHead: mergeHeadOf(), baseRef }) }).trim();
}

function adrNumberOf(fileName: string): string {
  return fileName.slice(0, fileName.indexOf('-'));
}

function entryKeyOf({ entry }: { entry: AllowEntry }): string {
  return JSON.stringify([entry.file, entry.rule, entry.detail, entry.adr]);
}

function renamedPathsOf({ baseCommit }: { baseCommit: string }): Map<string, string> {
  const renames = gitOf({ args: ['diff', '-M', '--name-status', baseCommit] })
    .split('\n')
    .filter((line) => line.startsWith('R'))
    .map((line) => line.split('\t'));
  return new Map(renames.map(([, from, to]) => [from, to]));
}

function movedEntryOf({ entry, renamedPaths }: { entry: AllowEntry; renamedPaths: Map<string, string> }): AllowEntry {
  const file = renamedPaths.get(entry.file) ?? entry.file;
  if (!entry.detail.startsWith('.')) return { ...entry, file };
  const renamedTarget = renamedPaths.get(`${normalize(join(dirname(entry.file), entry.detail))}.ts`);
  if (renamedTarget === undefined) return { ...entry, file };
  const detail = relative(dirname(file), renamedTarget.slice(0, -'.ts'.length));
  return { ...entry, file, detail: detail.startsWith('.') ? detail : `./${detail}` };
}

function unapprovedEntriesOf({
  baseEntries,
  currentEntries,
  newAdrNumbers,
}: {
  baseEntries: AllowEntry[];
  currentEntries: AllowEntry[];
  newAdrNumbers: string[];
}): AllowEntry[] {
  const baseKeys = new Set(baseEntries.map((entry) => entryKeyOf({ entry })));
  return currentEntries.filter((entry) => !baseKeys.has(entryKeyOf({ entry })) && !newAdrNumbers.includes(entry.adr));
}

function movedRatchetEntryOf({ entry, renamedPaths }: { entry: RatchetEntryFile; renamedPaths: Map<string, string> }): RatchetEntryFile {
  return { ...entry, file: renamedPaths.get(entry.file) ?? entry.file };
}

function raisedRatchetEntriesOf({
  baseEntries,
  currentEntries,
}: {
  baseEntries: RatchetEntryFile[];
  currentEntries: RatchetEntryFile[];
}): RatchetEntryFile[] {
  return currentEntries.filter((entry) => {
    const ruleIsNew = baseEntries.every((candidate) => candidate.rule !== entry.rule);
    if (ruleIsNew) return false;
    const base = baseEntries.find((candidate) => candidate.rule === entry.rule && candidate.file === entry.file);
    return base === undefined || base.count < entry.count;
  });
}

describe('the architecture ratchet owners', () => {
  it('tags the server app, the gate, libs and core by path', () => {
    expect(ratchetOwnerOf({ file: 'apps/server/src/brain-store.ts' })).toBe('T');
    expect(ratchetOwnerOf({ file: 'tools/cli/src/main.ts' })).toBe('N');
    expect(ratchetOwnerOf({ file: 'apps/media-container/src/main.ts' })).toBe('N');
    expect(ratchetOwnerOf({ file: 'libs/processors/src/index.ts' })).toBe('P');
    expect(ratchetOwnerOf({ file: 'libs/core/src/clock.ts' })).toBe('R');
    expect(ratchetOwnerOf({ file: 'apps/server/scripts/invite.ts' })).toBe('R');
    expect(ratchetOwnerOf({ file: 'apps/server/e2e/worker.ts' })).toBe('R');
  });
});

describe('the allow-list ratchet over the merge base', () => {
  const baseEntry: AllowEntry = { file: 'libs/a.ts', rule: 'fetch', detail: 'fetch', area: 'libs', adr: '0030' };
  const addedEntry: AllowEntry = { file: 'libs/b.ts', rule: 'fetch', detail: 'fetch', area: 'libs', adr: '0030' };

  it('flags an entry added over the base with no new ADR', () => {
    expect(unapprovedEntriesOf({ baseEntries: [baseEntry], currentEntries: [baseEntry, addedEntry], newAdrNumbers: [] })).toEqual([
      addedEntry,
    ]);
  });

  it('passes when an entry is removed from the base', () => {
    expect(unapprovedEntriesOf({ baseEntries: [baseEntry, addedEntry], currentEntries: [baseEntry], newAdrNumbers: [] })).toEqual([]);
  });

  it('passes an added entry tagged with an ADR that is new in this change', () => {
    const taggedEntry: AllowEntry = { ...addedEntry, adr: '0099' };
    expect(unapprovedEntriesOf({ baseEntries: [baseEntry], currentEntries: [baseEntry, taggedEntry], newAdrNumbers: ['0099'] })).toEqual(
      [],
    );
  });

  it('passes an entry that only followed a file rename, with the same rule, detail and ADR', () => {
    const renamedPaths = new Map([['libs/a.ts', 'libs/renamed.ts']]);
    const renamedEntry: AllowEntry = { ...baseEntry, file: 'libs/renamed.ts' };
    const baseEntries = [baseEntry].map((entry) => movedEntryOf({ entry, renamedPaths }));
    expect(unapprovedEntriesOf({ baseEntries, currentEntries: [renamedEntry], newAdrNumbers: [] })).toEqual([]);
  });

  it('flags a new entry next to an entry that followed a rename', () => {
    const renamedPaths = new Map([['libs/a.ts', 'libs/renamed.ts']]);
    const renamedEntry: AllowEntry = { ...baseEntry, file: 'libs/renamed.ts' };
    const baseEntries = [baseEntry].map((entry) => movedEntryOf({ entry, renamedPaths }));
    expect(unapprovedEntriesOf({ baseEntries, currentEntries: [renamedEntry, addedEntry], newAdrNumbers: [] })).toEqual([addedEntry]);
  });

  it('flags the same detail on a file that was not renamed', () => {
    const renamedPaths = new Map([['libs/a.ts', 'libs/renamed.ts']]);
    const sameDetailEntry: AllowEntry = { ...baseEntry, file: 'libs/c.ts' };
    const baseEntries = [baseEntry].map((entry) => movedEntryOf({ entry, renamedPaths }));
    expect(unapprovedEntriesOf({ baseEntries, currentEntries: [sameDetailEntry], newAdrNumbers: [] })).toEqual([sameDetailEntry]);
  });

  it('flags a renamed entry whose detail changed', () => {
    const renamedPaths = new Map([['libs/a.ts', 'libs/renamed.ts']]);
    const changedEntry: AllowEntry = { ...baseEntry, file: 'libs/renamed.ts', detail: 'other' };
    const baseEntries = [baseEntry].map((entry) => movedEntryOf({ entry, renamedPaths }));
    expect(unapprovedEntriesOf({ baseEntries, currentEntries: [changedEntry], newAdrNumbers: [] })).toEqual([changedEntry]);
  });

  it('flags a renamed entry whose ADR changed to one that is not new', () => {
    const renamedPaths = new Map([['libs/a.ts', 'libs/renamed.ts']]);
    const changedEntry: AllowEntry = { ...baseEntry, file: 'libs/renamed.ts', adr: '0031' };
    const baseEntries = [baseEntry].map((entry) => movedEntryOf({ entry, renamedPaths }));
    expect(unapprovedEntriesOf({ baseEntries, currentEntries: [changedEntry], newAdrNumbers: [] })).toEqual([changedEntry]);
  });
});

function existsAdr({ adr, adrNames }: { adr: string; adrNames: string[] }): boolean {
  return adrNames.some((name) => name.startsWith(`${adr}-`));
}

describe('media tool names outside the media adapter', () => {
  it('flags a media tool name in a tool or app source outside any adapters folder', () => {
    expect(
      vendorNameViolationsOf({
        file: 'tools/cli/src/planted.ts',
        text: "export const tool = 'ffmpeg';",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      vendorNameViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: "export const tool = 'pdfinfo';",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('allows a media tool name in an e2e fixture builder', () => {
    expect(
      vendorNameViolationsOf({
        file: 'apps/server/e2e/planted.ts',
        text: "export const tool = 'ffmpeg';",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('flags a media tool name in a string of a media-preparer business file', () => {
    const violations = vendorNameViolationsOf({
      file: 'libs/media-preparer/src/planted.ts',
      text: "export const tool = 'ffmpeg';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('flags a media tool flag constant in a media-preparer business file', () => {
    const violations = vendorNameViolationsOf({
      file: 'libs/media-preparer/src/planted.ts',
      text: "export const FFPROBE_FLAGS = ['-v'];",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('allows a media tool name inside an adapters folder of media-preparer', () => {
    const violations = vendorNameViolationsOf({
      file: 'libs/media-preparer/src/adapters/planted.ts',
      text: "export const tool = 'pdftoppm';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations).toEqual([]);
  });

  it('allows a media tool name in a media-preparer test file', () => {
    const violations = vendorNameViolationsOf({
      file: 'libs/media-preparer/src/planted.test.ts',
      text: "const tool = 'pdftotext';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations).toEqual([]);
  });
});

describe('vendor names in the core', () => {
  it('flags a registered processor name in an identifier of libs/core', () => {
    const violations = vendorNameViolationsOf({
      file: 'libs/core/src/planted.ts',
      text: 'export const client = new TypeSafeClient();',
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('flags a vendor name in a core test file', () => {
    const violations = vendorNameViolationsOf({
      file: 'libs/core/src/planted.test.ts',
      text: "const label = 'Cloudflare Workers AI';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('flags a registered processor name in a string of libs/core', () => {
    const violations = vendorNameViolationsOf({
      file: 'libs/core/src/planted.ts',
      text: "export const label = 'Cloudflare Workers AI';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('flags a registered processor host in a string of libs/core', () => {
    const violations = vendorNameViolationsOf({
      file: 'libs/core/src/planted.ts',
      text: "export const host = 'api.typesafe.ai';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('flags the registered container host only when it is the whole string', () => {
    expect(
      vendorNameViolationsOf({
        file: 'libs/core/src/planted.ts',
        text: "export const host = 'container';",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      vendorNameViolationsOf({
        file: 'libs/core/src/planted.ts',
        text: 'export const containerId = 1;',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('flags a vendor or model name from the token list in libs/core', () => {
    expect(
      vendorNameViolationsOf({
        file: 'libs/core/src/planted.ts',
        text: "export const example = 'for example claude-app';",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      vendorNameViolationsOf({
        file: 'libs/core/src/planted.ts',
        text: 'export const provider = new OpenRouterClient();',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      vendorNameViolationsOf({
        file: 'libs/core/src/planted.ts',
        text: "export const label = 'Durable Object';",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('flags the container identifier only when it is the whole name', () => {
    expect(
      vendorNameViolationsOf({
        file: 'libs/core/src/planted.ts',
        text: 'export const container = 1;',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
    expect(
      vendorNameViolationsOf({
        file: 'libs/core/src/planted.ts',
        text: 'export const containerId = 1;',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it.each(['libs/client/src/planted.ts', 'libs/store-sqlite/src/planted.ts', 'apps/media-container/src/planted.ts'])(
    'flags a vendor name in business code of %s',
    (file) => {
      const text = 'export const client = new TypeSafeClient();';
      expect(vendorNameViolationsOf({ file, text, compositionRoots: TEST_COMPOSITION_ROOTS }).length).toBe(1);
    },
  );

  it('ignores a package that is itself an integration with a vendor', () => {
    const text = 'export const client = new TypeSafeClient();';
    expect(vendorNameViolationsOf({ file: 'libs/jev-client/src/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual([]);
  });
});

describe('adapter placement rule', () => {
  it('flags an adapter-named file outside an adapters folder', () => {
    expect(adapterPlacementViolationsOf({ file: 'apps/server/src/planted-adapter.ts' }).length).toBe(1);
    expect(adapterPlacementViolationsOf({ file: 'libs/jev-client/src/planted-adapters.ts' }).length).toBe(1);
  });

  it('allows an adapter-named file inside an adapters folder, and its unit test', () => {
    expect(adapterPlacementViolationsOf({ file: 'apps/server/src/adapters/planted-adapter.ts' })).toEqual([]);
    expect(adapterPlacementViolationsOf({ file: 'apps/server/src/adapters/types/planted-adapter.types.ts' })).toEqual([]);
    expect(adapterPlacementViolationsOf({ file: 'apps/server/test/adapters/planted-adapter.test.ts' })).toEqual([]);
  });

  it('ignores a file that is not adapter-named', () => {
    expect(adapterPlacementViolationsOf({ file: 'apps/server/src/planted.ts' })).toEqual([]);
  });
});

const LEDGER_WRANGLER_FIXTURE = ['[[durable_objects.bindings]]', 'name = "LEDGER"', 'class_name = "LedgerShell"'].join('\n');

describe('worker entry logic', () => {
  const WORKER_ENTRY = 'apps/server/src/index.ts';

  it.each([
    ['a promise catch', 'export default { fetch: (request) => serve(request).catch((error) => failed(error)) };'],
    ['a storage write', 'async function store({ storage }) { await storage.put(KEY, 1); }'],
    ['a branch', 'export default { fetch: (request) => (request ? serve(request) : refuse()) };'],
    ['a try block', 'async function run() { try { await serve(); } finally { done(); } }'],
  ])('flags %s in the worker entry', (_name, text) => {
    expect(workerEntryLogicViolationsOf({ file: WORKER_ENTRY, text, workerEntries: [WORKER_ENTRY] }).length).toBeGreaterThan(0);
  });

  it('allows wiring in the worker entry', () => {
    const text = 'export default { fetch: (request, env) => serve({ request, ports: portsOf({ env }) }) };';
    expect(workerEntryLogicViolationsOf({ file: WORKER_ENTRY, text, workerEntries: [WORKER_ENTRY] })).toEqual([]);
  });

  it('ignores a root that is not a worker entry', () => {
    const text = 'async function run() { try { await serve(); } catch { fail(); } }';
    expect(workerEntryLogicViolationsOf({ file: 'tools/cli/src/main.ts', text, workerEntries: [WORKER_ENTRY] })).toEqual([]);
  });
});

describe('tooling infra rule', () => {
  it('flags a runtime node process or socket import in a tool source outside an adapters folder', () => {
    const violations = toolingInfraViolationsOf({
      file: 'tools/cli/docker/planted.ts',
      text: "import { spawn } from 'node:child_process';",
    });
    expect(violations).toEqual([
      {
        file: 'tools/cli/docker/planted.ts',
        rule: 'tooling-infra',
        detail: 'node:child_process: infrastructure outside an adapters folder',
      },
    ]);
  });

  it('flags an end-to-end harness that imports the file system or wrangler', () => {
    const violations = toolingInfraViolationsOf({
      file: 'apps/server/e2e/planted.ts',
      text: "import { readFile } from 'node:fs/promises';\nimport { unstable_dev } from 'wrangler';",
    });
    expect(violations.map(({ detail }) => detail)).toEqual([
      'node:fs/promises: infrastructure outside an adapters folder',
      'wrangler: infrastructure outside an adapters folder',
    ]);
  });

  it('allows a type-only import and an import inside an adapters folder', () => {
    expect(
      toolingInfraViolationsOf({ file: 'tools/cli/docker/planted.ts', text: "import type { ChildProcess } from 'node:child_process';" }),
    ).toEqual([]);
    expect(
      toolingInfraViolationsOf({ file: 'tools/e2e/src/adapters/planted.ts', text: "import { spawn } from 'node:child_process';" }),
    ).toEqual([]);
  });

  it('leaves app source to the infra role rule and ignores files outside tools and app tooling folders', () => {
    expect(toolingInfraViolationsOf({ file: 'apps/server/src/planted.ts', text: "import { spawn } from 'node:child_process';" })).toEqual(
      [],
    );
    expect(toolingInfraViolationsOf({ file: 'libs/core/src/planted.ts', text: "import { spawn } from 'node:child_process';" })).toEqual([]);
  });
});

describe('infra role rule', () => {
  it('flags an infrastructure type in business code of an app', () => {
    const violations = infraRoleViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: 'export function open({ directory }: { directory: D1Database }): void {}',
      compositionRoots: TEST_COMPOSITION_ROOTS,
      durableObjectClassNames: [],
    });
    expect(violations.map(({ detail }) => detail)).toEqual([expect.stringContaining('D1Database')]);
  });

  it.each(['ExecutionContext', 'RpcTarget', 'Container', 'D1Result', 'D1PreparedStatement', 'WorkerEntrypoint'])(
    'flags the infrastructure type %s in business code of an app',
    (name) => {
      const violations = infraRoleViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: `export function run({ handle }: { handle: ${name} }): void {}`,
        compositionRoots: TEST_COMPOSITION_ROOTS,
        durableObjectClassNames: [],
      });
      expect(violations.map(({ detail }) => detail)).toEqual([expect.stringContaining(name)]);
    },
  );

  it('flags a node module import in business code of an app', () => {
    const violations = infraRoleViolationsOf({
      file: 'apps/media-container/src/planted.ts',
      text: "import { createServer } from 'node:http';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
      durableObjectClassNames: [],
    });
    expect(violations.length).toBe(1);
  });

  it('allows infrastructure inside an adapters folder and in tests, and flags it in the Durable Object file', () => {
    const text = "import { RpcTarget } from 'cloudflare:workers';\nexport type Store = { directory: D1Database };";
    expect(
      infraRoleViolationsOf({
        file: 'apps/server/src/adapters/planted.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
        durableObjectClassNames: [],
      }),
    ).toEqual([]);
    expect(
      infraRoleViolationsOf({
        file: 'apps/server/src/brain-store.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
        durableObjectClassNames: [],
      }).length,
    ).toBeGreaterThan(0);
    expect(
      infraRoleViolationsOf({
        file: 'apps/server/test/planted.test.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
        durableObjectClassNames: [],
      }),
    ).toEqual([]);
  });

  it('exempts the media container entry only as a composition root, never by name', () => {
    const file = 'apps/media-container/src/main.ts';
    const text = "import { createServer } from 'node:http';";
    expect(infraRoleViolationsOf({ file, text, compositionRoots: [], durableObjectClassNames: [] }).length).toBe(1);
    expect(infraRoleViolationsOf({ file, text, compositionRoots: [file], durableObjectClassNames: [] })).toEqual([]);
  });

  it.each(['agents/mcp', '@simplewebauthn/server'])('flags an import of %s in business code of an app', (specifier) => {
    const violations = infraRoleViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: `import { thing } from '${specifier}';`,
      compositionRoots: TEST_COMPOSITION_ROOTS,
      durableObjectClassNames: [],
    });
    expect(violations.length).toBe(1);
  });

  it('ignores libraries, whose adapter role is checked by the import direction rule', () => {
    expect(
      infraRoleViolationsOf({
        file: 'libs/core/src/planted.ts',
        text: 'const x: D1Database = y;',
        compositionRoots: TEST_COMPOSITION_ROOTS,
        durableObjectClassNames: [],
      }),
    ).toEqual([]);
  });

  it('flags the rate limit binding, the durable object stub and the Cloudflare env in any position, destructured included', () => {
    const text = [
      'export function limit({ binding }: { binding: RateLimit }): void {}',
      'export function stub({ brain }: { brain: DurableObjectStub<Brain> }): void {}',
      'export function env({ env }: { env: Cloudflare.Env }): void {}',
      'const { MCP_LIMITER } = env;',
    ].join('\n');
    const details = infraRoleViolationsOf({
      file: 'apps/server/src/planted.ts',
      text,
      compositionRoots: TEST_COMPOSITION_ROOTS,
      durableObjectClassNames: [],
    }).map(({ detail }) => detail);
    expect(details).toEqual([
      expect.stringContaining('RateLimit'),
      expect.stringContaining('DurableObjectStub'),
      expect.stringContaining('Cloudflare'),
    ]);
  });

  it('lets a composition root use infrastructure types as wiring', () => {
    const text = 'export function serverPortsOf({ env }: { env: Cloudflare.Env }): string { return env.OAUTH_KV; }';
    expect(
      infraRoleViolationsOf({
        file: 'apps/server/src/index.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
        durableObjectClassNames: [],
      }),
    ).toEqual([]);
  });

  it('lets a composition root declare a Durable Object class that its fixture wrangler binds', () => {
    const wranglerConfigs = [{ file: 'apps/server/wrangler.toml', text: LEDGER_WRANGLER_FIXTURE }];
    const text = 'export class LedgerShell extends DurableBrainStore { constructor(state: DurableObjectState) { super(state); } }';
    expect(
      infraRoleViolationsOf({
        file: 'apps/server/src/index.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
        durableObjectClassNames: durableObjectClassNamesOf({ wranglerConfigs }),
      }),
    ).toEqual([]);
  });

  it('flags a Durable Object class named like a bound one but not bound by the fixture wrangler', () => {
    const wranglerConfigs = [{ file: 'apps/server/wrangler.toml', text: LEDGER_WRANGLER_FIXTURE }];
    const text = 'export class BrainStore extends DurableBrainStore { constructor(state: DurableObjectState) { super(state); } }';
    const violations = infraRoleViolationsOf({
      file: 'apps/server/src/index.ts',
      text,
      compositionRoots: TEST_COMPOSITION_ROOTS,
      durableObjectClassNames: durableObjectClassNamesOf({ wranglerConfigs }),
    });
    expect(violations.map(({ detail }) => detail)).toEqual([expect.stringContaining('DurableObjectState')]);
  });
});

describe('durable object shells', () => {
  it('reads the Durable Object and container class names that wrangler declares', () => {
    const wranglerConfigs = [
      {
        file: 'apps/server/wrangler.toml',
        text: [
          '[[durable_objects.bindings]]',
          'name = "BRAIN"',
          'class_name = "BrainStore"',
          '[[containers]]',
          'class_name = "MediaPreparationDurableContainer"',
        ].join('\n'),
      },
    ];
    expect(durableObjectClassNamesOf({ wranglerConfigs })).toEqual(['BrainStore', 'MediaPreparationDurableContainer']);
  });

  it('flags a branch in a declared Durable Object class', () => {
    const text =
      'export class BrainStore extends DurableBrainStore { constructor(state: DurableObjectState) { if (state) super(state); } }';
    const violations = durableObjectNeutralityViolationsOf({
      file: 'apps/server/src/index.ts',
      text,
      durableObjectClassNames: ['BrainStore'],
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.map(({ rule }) => rule)).toEqual([Rule.CompositionNeutrality]);
  });

  it('flags a method of a declared Durable Object class with more than five statements', () => {
    const body = Array.from({ length: 6 }, (_, index) => `const value${index} = ${index};`).join(' ');
    const text = `export class BrainStore extends DurableBrainStore { constructor(state: DurableObjectState) { ${body} super(state); } }`;
    const violations = durableObjectNeutralityViolationsOf({
      file: 'apps/server/src/index.ts',
      text,
      durableObjectClassNames: ['BrainStore'],
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('ignores a branch in a declared class outside the composition roots', () => {
    const text = 'export class BrainStore { constructor(state: DurableObjectState) { if (state) super(state); } }';
    expect(
      durableObjectNeutralityViolationsOf({
        file: 'apps/server/test/worker-entry.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
        durableObjectClassNames: ['BrainStore'],
      }),
    ).toEqual([]);
  });
});

describe('cloudflare import rule', () => {
  it('flags a cloudflare package or module import in business code of an app', () => {
    const violations = cloudflareImportViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';\nimport { RpcTarget } from 'cloudflare:workers';",
    });
    expect(violations.map(({ detail }) => detail)).toEqual([
      expect.stringContaining('@cloudflare/workers-oauth-provider'),
      expect.stringContaining('cloudflare:workers'),
    ]);
  });

  it('allows a cloudflare import inside an adapters folder and in tests, and flags it in the Durable Object file', () => {
    const text = "import { RpcTarget } from 'cloudflare:workers';";
    expect(cloudflareImportViolationsOf({ file: 'apps/server/src/adapters/planted.ts', text })).toEqual([]);
    expect(cloudflareImportViolationsOf({ file: 'apps/server/src/brain-store.ts', text }).length).toBeGreaterThan(0);
    expect(cloudflareImportViolationsOf({ file: 'apps/server/test/planted.test.ts', text })).toEqual([]);
  });
});

describe('adapter package import rule', () => {
  const packageDirs = { 'store-sqlite': 'libs/store-sqlite' };
  const adapterDirectories = ['libs/store-sqlite'];

  it('flags business code of an app that imports an adapter package', () => {
    const violations = adapterPackageImportViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "import { sqlGraphRepository } from '@akasha/store-sqlite';",
      packageDirs,
      adapterDirectories,
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('allows the adapter package in composition roots, adapters folders and relative imports', () => {
    const text = "import { sqlGraphRepository } from '@akasha/store-sqlite';\nimport { x } from './y';";
    expect(
      adapterPackageImportViolationsOf({
        file: 'apps/server/src/index.ts',
        text,
        packageDirs,
        adapterDirectories,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      adapterPackageImportViolationsOf({
        file: 'apps/server/src/adapters/planted.ts',
        text,
        packageDirs,
        adapterDirectories,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      adapterPackageImportViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: "import { x } from './y';",
        packageDirs,
        adapterDirectories,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });
});

describe('adapter import direction rule', () => {
  it('flags business code of an app that imports from an adapters folder', () => {
    const violations = adapterImportDirectionViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "import { d1DirectoryStoreOf } from './adapters/d1-directory-store';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.map(({ detail }) => detail)).toEqual([expect.stringContaining('./adapters/d1-directory-store')]);
  });

  it('allows the adapters folder in composition roots, adapters and tests, and flags a business file that reaches it', () => {
    const text = "import { d1DirectoryStoreOf } from './adapters/d1-directory-store';";
    expect(
      adapterImportDirectionViolationsOf({ file: 'apps/server/src/index.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }),
    ).toEqual([]);
    expect(
      adapterImportDirectionViolationsOf({ file: 'apps/server/src/brain-store.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBeGreaterThan(0);
    expect(
      adapterImportDirectionViolationsOf({ file: 'apps/server/src/adapters/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }),
    ).toEqual([]);
    expect(
      adapterImportDirectionViolationsOf({ file: 'apps/server/test/planted.test.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }),
    ).toEqual([]);
  });

  it('ignores business imports that do not reach an adapters folder', () => {
    expect(
      adapterImportDirectionViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: "import { x } from './time';",
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });
});

describe('vendor names in the server business code', () => {
  it('flags a verifier vendor name in an identifier of apps/server', () => {
    const violations = vendorNameViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: 'const jevVerifier = 1;',
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('flags a vendor name in a user-facing string of apps/server', () => {
    const violations = vendorNameViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "export const label = 'verified by Jev after storage';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('ignores a server test file, whose fixtures may name a provider', () => {
    const violations = vendorNameViolationsOf({
      file: 'apps/server/test/planted.test.ts',
      text: "const model = 'whisper-large-v3';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations).toEqual([]);
  });

  it('ignores the container identifier outside libs/core', () => {
    expect(
      vendorNameViolationsOf({
        file: 'apps/server/src/planted.ts',
        text: 'const container = 1;',
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('flags a vendor name in a server source file that is not an adapter', () => {
    const violations = vendorNameViolationsOf({
      file: 'apps/server/src/owner-tools.ts',
      text: "const provider = 'qwen';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });

  it('allows vendor names in a file of an adapters folder', () => {
    const text = 'export const client = new TypeSafeClient(); const jevVerifier = 1;';
    expect(vendorNameViolationsOf({ file: 'apps/server/src/adapters/planted.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual(
      [],
    );
  });

  it('allows vendor names in an adapter file, its tests and the composition roots', () => {
    const text = 'export const client = new TypeSafeClient(); const jevVerifier = 1;';
    expect(
      vendorNameViolationsOf({
        file: 'apps/server/src/adapters/source-verifier-adapter.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      vendorNameViolationsOf({
        file: 'apps/server/test/adapters/source-verifier-adapter.test.ts',
        text,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(vendorNameViolationsOf({ file: 'apps/server/src/index.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual([]);
  });

  it('flags vendor names in a configuration file outside an adapters folder and allows them in the environment declaration', () => {
    const text = "JevSystemOneUrl = 'JEV_SYSTEM_ONE_URL', TYPESAFE_API_KEY?: string;";
    expect(
      vendorNameViolationsOf({ file: 'apps/server/src/configuration.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS }).map(
        ({ detail }) => detail,
      ),
    ).toEqual(['JevSystemOneUrl', 'JEV_SYSTEM_ONE_URL', 'TYPESAFE_API_KEY']);
    expect(vendorNameViolationsOf({ file: 'apps/server/src/adapters/env.d.ts', text, compositionRoots: TEST_COMPOSITION_ROOTS })).toEqual(
      [],
    );
  });

  it('flags a vendor name in a vitest configuration of an app', () => {
    const violations = vendorNameViolationsOf({
      file: 'apps/server/vitest.config.ts',
      text: "const model = 'qwen';",
      compositionRoots: TEST_COMPOSITION_ROOTS,
    });
    expect(violations.length).toBe(1);
  });
});

describe('prompt file rule', () => {
  it('flags a prompt XML tag in a template literal outside a prompt file', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: 'export const text = `<role>You help.</role>`;',
    });
    expect(violations.length).toBe(1);
  });

  it('flags a prompt XML tag in a string literal outside a prompt file', () => {
    const violations = promptFileViolationsOf({ file: 'libs/edge/src/planted.ts', text: "export const text = '<output>JSON</output>';" });
    expect(violations.length).toBe(1);
  });

  it('allows a prompt XML tag inside a prompt file', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/prompts/planted.prompt.ts',
      text: 'export const text = `<role>You help.</role>`;',
    });
    expect(violations).toEqual([]);
  });

  it('flags a system message whose content is a local variable', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "const messages = [{ role: 'system', content: instruction }];",
    });
    expect(violations.length).toBe(1);
  });

  it('flags a system message whose content comes from a non-prompt module', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "import { buildText } from './planted';\nconst messages = [{ role: 'system', content: buildText() }];",
    });
    expect(violations.length).toBe(1);
  });

  it('allows a system message whose content is a call imported from a prompt file', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "import { buildPrompt } from './planted.prompt';\nconst messages = [{ role: 'system', content: buildPrompt() }];",
    });
    expect(violations).toEqual([]);
  });

  it('flags a literal tool description outside src/prompts', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted-tools.ts',
      text: "server.registerTool(Tool.Search, { description: 'Searches terms.', inputSchema: schema }, handler);",
    });
    expect(violations.length).toBe(1);
  });

  it('flags a template or concatenated description of a prompt or resource', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "server.registerPrompt(Name.Recall, { description: `Up to ${LIMIT} items` }, run);\nserver.registerResource(Name.Scopes, URI, { description: 'a' + LIMIT }, read);",
    });
    expect(violations.length).toBe(2);
  });

  it('allows a description imported from a prompt file', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted-tools.ts',
      text: "import { SEARCH_DESCRIPTION } from './prompts/planted.prompt';\nserver.registerTool(Tool.Search, { description: SEARCH_DESCRIPTION, inputSchema: schema }, handler);",
    });
    expect(violations).toEqual([]);
  });

  it('allows a description that is data and not in a registration call', () => {
    const violations = promptFileViolationsOf({ file: 'apps/server/src/planted.ts', text: "const box = { description: 'A box' };" });
    expect(violations).toEqual([]);
  });

  it('allows a user message whose content is a local variable', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "const messages = [{ role: 'user', content: text }];",
    });
    expect(violations).toEqual([]);
  });

  it('flags a prompt file importing a module that is not constants or types', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/prompts/planted.prompt.ts',
      text: "import { PERSONA } from './persona';\nexport const text = 'x';",
    });
    expect(violations.length).toBe(1);
  });

  it('allows a prompt file importing constants, core and types', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/prompts/planted.prompt.ts',
      text: "import { LIMIT } from './constants';\nimport { Domain } from '@akasha/core';\nimport type { Item } from './input';\nexport const text = `${LIMIT} ${Domain.Work}`;",
    });
    expect(violations).toEqual([]);
  });

  it('flags a prompt file outside a prompts folder', () => {
    const violations = promptFileViolationsOf({ file: 'apps/server/src/planted.prompt.ts', text: "export const text = 'Hello.';" });
    expect(violations.length).toBe(1);
  });

  it('flags a source file inside a prompts folder that is not a prompt file', () => {
    const violations = promptFileViolationsOf({ file: 'libs/core/src/prompts/planted.ts', text: "export const text = 'Hello.';" });
    expect(violations.length).toBe(1);
  });

  it('allows a prompt file inside a prompts folder', () => {
    const violations = promptFileViolationsOf({ file: 'libs/core/src/prompts/planted.prompt.ts', text: "export const text = 'Hello.';" });
    expect(violations).toEqual([]);
  });

  it('allows a test file inside a prompts folder', () => {
    const violations = promptFileViolationsOf({ file: 'libs/core/src/prompts/planted.test.ts', text: "export const text = 'Hello.';" });
    expect(violations).toEqual([]);
  });

  it('flags a prompt file exporting a value that is not text', () => {
    const violations = promptFileViolationsOf({ file: 'tools/benchmark/src/prompts/planted.prompt.ts', text: 'export const limit = 5;' });
    expect(violations.length).toBe(1);
  });

  it('allows a prompt file exporting text, objects of text and functions', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/prompts/planted.prompt.ts',
      text: "export const first = 'x';\nexport const second = { label: 'y' };\nexport function third({ name }: { name: string }): string { return `${name}`; }",
    });
    expect(violations).toEqual([]);
  });
});

describe('type file rule', () => {
  it('accepts a types file in the types folder of a test-support source root', () => {
    const violations = typeFileViolationsOf({
      file: 'libs/core/test-support/types/planted.types.ts',
      text: 'export type Planted = { id: string };',
    });
    expect(violations).toEqual([]);
  });

  it('accepts a types file in the types folder of an adapters folder', () => {
    const violations = typeFileViolationsOf({
      file: 'apps/server/src/adapters/types/d1-directory-store.types.ts',
      text: 'export type OwnerRow = { id: string };',
    });
    expect(violations).toEqual([]);
  });

  it('flags a types file loose in an adapters folder', () => {
    const violations = typeFileViolationsOf({
      file: 'apps/server/src/adapters/d1-directory-store.types.ts',
      text: 'export type OwnerRow = { id: string };',
    });
    expect(violations.length).toBe(1);
  });

  it('flags a types file outside a types folder', () => {
    const violations = typeFileViolationsOf({ file: 'libs/core/src/planted.types.ts', text: 'export type Planted = { id: string };' });
    expect(violations.length).toBe(1);
  });

  it('flags a runtime value exported from a types folder', () => {
    const violations = typeFileViolationsOf({ file: 'libs/core/src/types/planted.types.ts', text: 'export const LIMIT = 5;' });
    expect(violations.length).toBe(1);
  });

  it('flags an enum exported from a types folder', () => {
    const violations = typeFileViolationsOf({ file: 'libs/core/src/types/planted.types.ts', text: "export enum Kind { Plain = 'plain' }" });
    expect(violations.length).toBe(1);
  });

  it('flags an exported type outside the types folder and the port files', () => {
    const violations = typeFileViolationsOf({ file: 'libs/core/src/planted.ts', text: 'export type Planted = { id: string };' });
    expect(violations.length).toBe(1);
  });

  it('flags an exported interface outside the types folder and the port files', () => {
    const violations = typeFileViolationsOf({ file: 'libs/core/src/planted.ts', text: 'export interface Planted { id: string }' });
    expect(violations.length).toBe(1);
  });

  it('allows types exported from a types folder', () => {
    const text = 'export type Planted = { id: string };\nexport interface Other { id: string }';
    expect(typeFileViolationsOf({ file: 'libs/core/src/types/planted.types.ts', text })).toEqual([]);
  });

  it('allows types exported from the types folder of a scripts source root', () => {
    expect(
      typeFileViolationsOf({ file: 'apps/server/scripts/types/planted.types.ts', text: 'export type Planted = { id: string };' }),
    ).toEqual([]);
  });

  it('allows types exported from the types folder of an e2e source root', () => {
    expect(typeFileViolationsOf({ file: 'apps/server/e2e/types/planted.types.ts', text: 'export type Planted = { id: string };' })).toEqual(
      [],
    );
  });

  it('flags a runtime value exported from a file in the types folder of a scripts source root', () => {
    expect(typeFileViolationsOf({ file: 'apps/server/scripts/types/planted.ts', text: 'export const LIMIT = 5;' }).length).toBe(1);
  });

  it('allows an exported type in a port file', () => {
    expect(
      typeFileViolationsOf({ file: 'libs/core/src/planted-port.ts', text: 'export interface PlantedPort { read(): string }' }),
    ).toEqual([]);
  });

  it('allows a non-exported type and a test file', () => {
    expect(typeFileViolationsOf({ file: 'libs/core/src/planted.ts', text: 'type Local = { id: string };' })).toEqual([]);
    expect(typeFileViolationsOf({ file: 'libs/core/src/planted.test.ts', text: 'export type Planted = { id: string };' })).toEqual([]);
  });
});

describe('prompt file rule, bypass forms', () => {
  it('flags a system message whose role is written with as const', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "const messages = [{ role: 'system' as const, content: instruction }];",
    });
    expect(violations.length).toBe(1);
  });

  it('flags a system message whose role key is quoted', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "const messages = [{ 'role': 'system', content: instruction }];",
    });
    expect(violations.length).toBe(1);
  });

  it('flags a prompt file that re-exports from a module that is not constants or types', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/prompts/planted.prompt.ts',
      text: "export * from './persona';",
    });
    expect(violations.length).toBe(1);
  });

  it('flags a prompt file with a default export', () => {
    const violations = promptFileViolationsOf({ file: 'tools/benchmark/src/prompts/planted.prompt.ts', text: "export default 'text';" });
    expect(violations.length).toBe(1);
  });

  it('flags a prompt file that loads a module dynamically', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/prompts/planted.prompt.ts',
      text: "export function load() { return import('./persona'); }",
    });
    expect(violations.length).toBe(1);
  });

  it('flags an exported prompt whose template calls a function', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/prompts/planted.prompt.ts',
      text: 'export const stamp = `${Date.now()}`;',
    });
    expect(violations.length).toBe(1);
  });

  it('allows a prompt file importing a module whose name ends in constants', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/prompts/planted.prompt.ts',
      text: "import { LIMIT } from './harness-constants';\nexport const text = `${LIMIT}`;",
    });
    expect(violations).toEqual([]);
  });
});

describe('prompt file rule, folded text and scoped identifiers', () => {
  it('flags a prompt XML tag built by string concatenation outside a prompt file', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "export const text = '<rol' + 'e>You help.</role>';",
    });
    expect(violations.length).toBe(1);
  });

  it('flags an exported prompt that takes its text from an identifier bound to process.env', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/prompts/planted.prompt.ts',
      text: 'const environment = process.env;\nexport const text = environment;',
    });
    expect(violations.length).toBe(1);
  });

  it('allows an exported prompt that takes its text from a local text identifier', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/prompts/planted.prompt.ts',
      text: "const greeting = 'hi';\nexport const text = greeting;",
    });
    expect(violations).toEqual([]);
  });

  it('flags an exported template that interpolates an identifier bound to process.env', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/prompts/planted.prompt.ts',
      text: 'const environment = process.env;\nexport const text = `${environment}`;',
    });
    expect(violations.length).toBe(1);
  });
});

describe('merge base of the allow-list ratchet', () => {
  it('compares with the branch point when no merge is in progress', () => {
    expect(mergeBaseArgsOf({ mergeHead: null, baseRef: 'origin/main' })).toEqual(['merge-base', 'HEAD', 'origin/main']);
  });

  it('compares with the merge head while a merge is in progress, so the approved main entries are not new', () => {
    expect(mergeBaseArgsOf({ mergeHead: 'abc123', baseRef: 'origin/main' })).toEqual(['merge-base', 'abc123', 'origin/main']);
  });
});

describe('contract suite rule', () => {
  const PORT_TYPES = ['SpendLedger'];

  function sourcesOf(fixtures: Record<string, string>): { file: string; text: string }[] {
    return Object.entries(fixtures).map(([file, text]) => ({ file, text }));
  }

  it('flags a new fake with no contract suite that imports it', () => {
    const sources = sourcesOf({ 'tools/cli/src/fake-planted.ts': 'export function createFakePlanted(): SpendLedger {}' });
    expect(contractSuiteViolationsOf({ sources, portTypeNames: PORT_TYPES })).toEqual([
      { file: 'tools/cli/src/fake-planted.ts', rule: Rule.ContractSuite, detail: 'no contract suite' },
    ]);
  });

  it('skips a type-only file in a types folder even when its name starts with fake', () => {
    const sources = sourcesOf({ 'tools/recall-eval/src/types/fake-mcp.types.ts': 'export type FakeMcpOptions = { port: number };' });
    expect(contractSuiteViolationsOf({ sources, portTypeNames: PORT_TYPES })).toEqual([]);
  });

  it('passes a fake whose contract suite imports it', () => {
    const sources = sourcesOf({
      'tools/cli/src/fake-planted.ts': 'export function createFakePlanted(): SpendLedger {}',
      'tools/cli/src/planted.contract.test.ts': "import { createFakePlanted } from './fake-planted';",
    });
    expect(contractSuiteViolationsOf({ sources, portTypeNames: PORT_TYPES })).toEqual([]);
  });

  it('does not count an ordinary test that imports the fake as its contract suite', () => {
    const sources = sourcesOf({
      'tools/cli/src/fake-planted.ts': 'export function createFakePlanted(): SpendLedger {}',
      'tools/cli/src/planted.test.ts': "import { createFakePlanted } from './fake-planted';",
    });
    expect(contractSuiteViolationsOf({ sources, portTypeNames: PORT_TYPES })).toHaveLength(1);
  });

  it('flags a fake or memory factory whose return type is an exported port with no contract suite', () => {
    const sources = sourcesOf({ 'libs/planted/src/ledger.ts': 'export function memoryLedger({ name }: { name: string }): SpendLedger {}' });
    expect(contractSuiteViolationsOf({ sources, portTypeNames: PORT_TYPES })).toEqual([
      { file: 'libs/planted/src/ledger.ts', rule: Rule.ContractSuite, detail: 'no contract suite' },
    ]);
  });

  it('ignores a factory whose return type is not an exported port', () => {
    const sources = sourcesOf({ 'libs/planted/src/ledger.ts': 'export function memoryLedger(): Plain {}' });
    expect(contractSuiteViolationsOf({ sources, portTypeNames: PORT_TYPES })).toEqual([]);
  });

  it('skips a fake module that exports no port, an HTTP double included', () => {
    const sources = sourcesOf({
      'tools/cli/test/fakes/fake-server.ts': 'export function createFakeServer(): FakeServer {}',
      'tools/cli/test/fakes/fake-reply.ts': 'export function createFakeReply(): SpendLedger { return new Response(); }',
      'tools/cli/test/fakes/fake-json.ts': 'export function createFakeJson(): SpendLedger { return Response.json({}); }',
    });
    expect(contractSuiteViolationsOf({ sources, portTypeNames: PORT_TYPES })).toEqual([]);
  });

  it('flags a fake class that implements a port with no contract suite', () => {
    const sources = sourcesOf({ 'tools/cli/test/fakes/fake-ledger.ts': 'export class FakeLedger implements SpendLedger {}' });
    expect(contractSuiteViolationsOf({ sources, portTypeNames: PORT_TYPES }).length).toBe(1);
  });
});

describe('test support rule', () => {
  it('flags a production file importing the test support', () => {
    const text = "import { describePauseContract } from '@akasha/core/test-support';";
    expect(testSupportViolationsOf({ file: 'apps/server/src/planted.ts', text })).toEqual([
      { file: 'apps/server/src/planted.ts', rule: Rule.TestSupport, detail: '@akasha/core/test-support' },
    ]);
  });

  it('allows a test file to import the test support', () => {
    const text = "import { describePauseContract } from '@akasha/core/test-support';";
    expect(testSupportViolationsOf({ file: 'apps/server/test/pause.contract.test.ts', text })).toEqual([]);
    expect(testSupportViolationsOf({ file: 'tools/cli/test/fixture.ts', text })).toEqual([]);
  });
});

describe('handoff attachment isolation', () => {
  it('flags a memory module that imports the handoff attachment store', () => {
    const violations = handoffAttachmentIsolationViolationsOf({
      file: 'apps/server/src/search-results.ts',
      text: "import { x } from './handoff-attachment-repository';",
    });
    expect(violations.map(({ rule }) => rule)).toEqual(['handoff-attachment-isolation']);
  });

  it('flags a handoff attachment module that imports the indexing path', () => {
    const violations = handoffAttachmentIsolationViolationsOf({
      file: 'apps/server/src/handoff-attachments.ts',
      text: "import { y } from './embedding-backfill';",
    });
    expect(violations.map(({ rule }) => rule)).toEqual(['handoff-attachment-isolation']);
  });

  it('allows the handoff tools to import the handoff attachment modules', () => {
    expect(
      handoffAttachmentIsolationViolationsOf({
        file: 'apps/server/src/handoff-tools.ts',
        text: "import { z } from './handoff-attachments';",
      }),
    ).toEqual([]);
  });

  it('allows a memory module without any handoff attachment import', () => {
    expect(
      handoffAttachmentIsolationViolationsOf({ file: 'apps/server/src/search-results.ts', text: "import { z } from './constants';" }),
    ).toEqual([]);
  });
});

describe('vendor vocabulary rule', () => {
  it('flags the MCP SDK imported outside an adapters folder', () => {
    const text = "import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';";
    expect(vendorVocabularyViolationsOf({ file: 'apps/server/src/planted.ts', text }).length).toBeGreaterThan(0);
  });

  it('flags a vendor name in an exported identifier or type outside an adapters folder', () => {
    const text = 'export function durableObjectStubOf(): number { return 1; }\nexport type R2Bucket = string;';
    expect(vendorVocabularyViolationsOf({ file: 'libs/core/src/planted.ts', text }).length).toBe(2);
  });

  it('flags a vendor name in an imported binding and in a file name', () => {
    expect(vendorVocabularyViolationsOf({ file: 'apps/server/src/planted.ts', text: "import { workersAi } from './x';" }).length).toBe(1);
    expect(vendorVocabularyViolationsOf({ file: 'apps/server/src/cloudflare-stores.ts', text: 'export const x = 1;' }).length).toBe(1);
  });

  it('flags a vendor name in the string value of an exported constant in a constants module', () => {
    const text = "export const SPEND_FILE_NAME = 'spend-openrouter.json';";
    expect(vendorVocabularyViolationsOf({ file: 'tools/benchmark/src/constants.ts', text }).length).toBe(1);
    expect(vendorVocabularyViolationsOf({ file: 'tools/benchmark/src/paths.ts', text })).toEqual([]);
  });

  it('does not flag a name that only contains vocabulary letters', () => {
    const text = 'export const kvalue = 1;\nexport const jevons = 2;\nexport const d10 = 3;';
    expect(vendorVocabularyViolationsOf({ file: 'libs/core/src/planted.ts', text })).toEqual([]);
  });

  it('allows vendor names inside adapters folders and the gate', () => {
    const text = "import { McpServer } from '@modelcontextprotocol/sdk';\nexport class DurableObjectStub {}";
    expect(vendorVocabularyViolationsOf({ file: 'apps/server/src/adapters/mcp/server.ts', text })).toEqual([]);
    expect(vendorVocabularyViolationsOf({ file: 'libs/jev-client/src/adapters/jev.ts', text })).toEqual([]);
    expect(vendorVocabularyViolationsOf({ file: 'tools/architecture/src/rules.ts', text })).toEqual([]);
  });

  it('flags vendor names in an adapter package outside its adapters folder, and not the package name', () => {
    const text = "export const JEV_MODEL = 'jev-latest';\nexport class DurableObjectStub {}";
    expect(vendorVocabularyViolationsOf({ file: 'libs/jev-client/src/constants.ts', text }).length).toBe(3);
    expect(vendorVocabularyViolationsOf({ file: 'libs/store-sqlite/src/cloudflare.ts', text }).length).toBeGreaterThan(0);
    expect(vendorVocabularyViolationsOf({ file: 'libs/jev-client/src/index.ts', text: "export * from './adapters/constants';" })).toEqual(
      [],
    );
  });

  it('flags a service vendor name in business code and in test roots', () => {
    const text = "import { McpServer } from '@modelcontextprotocol/sdk';";
    expect(vendorVocabularyViolationsOf({ file: 'apps/server/src/planted.ts', text }).length).toBeGreaterThan(0);
    expect(vendorVocabularyViolationsOf({ file: 'apps/server/test/planted.ts', text }).length).toBeGreaterThan(0);
  });

  it('flags a local tool name in business code, and allows it in test roots', () => {
    const text = "export const ffmpegPath = 'ffmpeg';";
    expect(vendorVocabularyViolationsOf({ file: 'libs/media-preparer/src/planted.ts', text }).length).toBeGreaterThan(0);
    expect(vendorVocabularyViolationsOf({ file: 'libs/media-preparer/test/planted.test.ts', text })).toEqual([]);
  });

  it.each(['tools/e2e/src/planted.ts', 'apps/server/e2e/planted.ts', 'tools/cli/docker/planted.ts'])(
    'flags a local tool name in the non-test file %s of a test root',
    (file) => {
      const text = "export const wranglerConfig = 'wrangler.toml';";
      expect(localToolVocabularyViolationsOf({ file, text }).length).toBeGreaterThan(0);
    },
  );

  it.each(['tools/e2e/src/adapters/planted.ts', 'tools/e2e/src/planted.test.ts', 'libs/media-preparer/src/planted.ts'])(
    'leaves %s to the other rules: an adapters folder, a test file or business code',
    (file) => {
      const text = "export const wranglerConfig = 'wrangler.toml';";
      expect(localToolVocabularyViolationsOf({ file, text })).toEqual([]);
    },
  );

  it('flags a vendor name in a business file or folder name', () => {
    expect(
      vendorVocabularyViolationsOf({ file: 'apps/server/src/workers-ai-planted.ts', text: 'export const x = 1;' }).length,
    ).toBeGreaterThan(0);
  });
});

describe('adapter dependency rule', () => {
  it('flags a runtime import of a use case from an adapter', () => {
    const text = "import { registerOwnerTools } from '../../owner-tools';";
    expect(
      adapterDependencyViolationsOf({ file: 'apps/server/src/adapters/mcp/server.ts', text, constantNames: [], adapterDirectories: [] })
        .length,
    ).toBe(1);
  });

  it('allows a runtime import of a workspace package from an adapter', () => {
    const text = "import { instantOf } from '../time';";
    expect(adapterDependencyViolationsOf({ file: 'apps/server/src/adapters/box-adapter.ts', text, constantNames: [] }).length).toBe(1);
  });

  it('allows type-only imports and constants, and imports inside the adapters folder', () => {
    const text = [
      "import type { Clock } from '../ports';",
      "import { type Clock as Other } from '@akasha/core';",
      "import { FALLBACK } from '../constants';",
      "import { EdgeJobState } from '@akasha/core';",
      "import { helperOf } from './mcp/helper';",
      "import { z } from 'zod';",
    ].join('\n');
    expect(
      adapterDependencyViolationsOf({
        file: 'apps/server/src/adapters/box-adapter.ts',
        text,
        constantNames: ['EdgeJobState'],
        adapterDirectories: [],
      }),
    ).toEqual([]);
  });

  it('does not check files outside an adapters folder or tests', () => {
    const text = "import { registerOwnerTools } from '../owner-tools';";
    expect(
      adapterDependencyViolationsOf({ file: 'apps/server/src/brain-store.ts', text, constantNames: [], adapterDirectories: [] }),
    ).toEqual([]);
    expect(
      adapterDependencyViolationsOf({
        file: 'apps/server/src/adapters/box-adapter.test.ts',
        text,
        constantNames: [],
        adapterDirectories: [],
      }),
    ).toEqual([]);
  });
});

describe('adapter classification rule', () => {
  const ADAPTER = 'apps/server/src/adapters/embedder-adapter.ts';

  it('flags an adapter that tests the message of an error against a classification pattern', () => {
    const text =
      "import { QUOTA_PATTERN } from '../constants';\nexport function kindOf({ error }: { error: unknown }) { return QUOTA_PATTERN.test(String(error)); }";
    expect(adapterClassificationViolationsOf({ file: ADAPTER, text }).length).toBe(1);
    const caught = 'export function a() { try { run(); } catch (error) { return QUOTA_PATTERN.test(String(error)); } }';
    expect(adapterClassificationViolationsOf({ file: ADAPTER, text: caught }).length).toBe(1);
  });

  it('allows an adapter that parses text with a pattern', () => {
    const text = [
      'export const count = (output: string) => PAGE_COUNT_PATTERN.exec(output);',
      'export const clean = (line: string) => line.replace(BRACKETED_PREFIX_PATTERN, "");',
      'export const isDrive = (name: string) => WINDOWS_DRIVE_PATTERN.test(name);',
    ].join('\n');
    expect(adapterClassificationViolationsOf({ file: ADAPTER, text })).toEqual([]);
  });

  it('flags an adapter that raises a transient, quota or gone error', () => {
    const text = [
      'export function a(status: number) { return status >= 500 ? new TransientPreparationError() : new Error(); }',
      'export function b() { return new QuotaExhaustedError(); }',
      'export function c() { return new MediaUploadGoneError(); }',
    ].join('\n');
    expect(adapterClassificationViolationsOf({ file: ADAPTER, text }).length).toBe(3);
  });

  it('allows an adapter that raises a plain error and ignores tests and business files', () => {
    const text = "export function a() { return new Error('down'); }";
    const classifying = 'export function a() { return new QuotaExhaustedError(); }';
    expect(adapterClassificationViolationsOf({ file: ADAPTER, text })).toEqual([]);
    expect(adapterClassificationViolationsOf({ file: 'apps/server/src/adapters/a.test.ts', text: classifying })).toEqual([]);
    expect(adapterClassificationViolationsOf({ file: 'apps/server/src/source-embedder.ts', text: classifying })).toEqual([]);
  });
});

describe('adapter contract import rule', () => {
  it('flags an adapter that imports an error class and an enum from a business module', () => {
    const text = "import { GrantStoreError, GrantStoreFailure } from '../grants';";
    const violations = adapterContractImportViolationsOf({
      file: 'apps/server/src/adapters/grant-store.ts',
      text,
      constantNames: ['GrantStoreError', 'GrantStoreFailure'],
    });
    expect(violations.length).toBe(1);
  });

  it('allows constants, enums and port modules, and imports inside an adapters folder', () => {
    const text = [
      "import { LIMIT } from '../constants';",
      "import { HttpMethod } from '../enums';",
      "import { MediaToolFailedError } from '../media-preparer-port';",
      "import { helperOf } from './helper';",
      "import { tokenOf } from './adapters/token';",
    ].join('\n');
    expect(
      adapterContractImportViolationsOf({
        file: 'apps/server/src/adapters/box-adapter.ts',
        text,
        constantNames: ['LIMIT', 'HttpMethod', 'MediaToolFailedError', 'helperOf', 'tokenOf'],
      }),
    ).toEqual([]);
  });

  it('leaves a function import to the adapter dependency rule and ignores type imports, tests and business files', () => {
    const functionImport = "import { instantOf } from '../time';";
    const typeImport = "import type { GrantStoreError } from '../grants';";
    const errorImport = "import { GrantStoreError } from '../grants';";
    expect(adapterContractImportViolationsOf({ file: 'apps/server/src/adapters/a.ts', text: functionImport, constantNames: [] })).toEqual(
      [],
    );
    expect(
      adapterContractImportViolationsOf({ file: 'apps/server/src/adapters/a.ts', text: typeImport, constantNames: ['GrantStoreError'] }),
    ).toEqual([]);
    expect(
      adapterContractImportViolationsOf({
        file: 'apps/server/src/adapters/a.test.ts',
        text: errorImport,
        constantNames: ['GrantStoreError'],
      }),
    ).toEqual([]);
    expect(
      adapterContractImportViolationsOf({ file: 'apps/server/src/grants.ts', text: errorImport, constantNames: ['GrantStoreError'] }),
    ).toEqual([]);
  });
});

describe('adapter core import rule', () => {
  it('flags a runtime import of a core function from an adapter', () => {
    const text = "import { destroyOwnerPreparations } from '@akasha/core';";
    expect(
      adapterCoreImportViolationsOf({ file: 'apps/server/src/adapters/owner-deletion-stores.ts', text, constantNames: [] }).length,
    ).toBe(1);
  });

  it('flags each function of a mixed runtime import and not the constants', () => {
    const text = "import { EdgeJobState, instantOf, sha256Of } from '@akasha/core';";
    const violations = adapterCoreImportViolationsOf({
      file: 'apps/server/src/adapters/edge-adapter.ts',
      text,
      constantNames: ['EdgeJobState'],
    });
    expect(violations.map(({ detail }) => detail.split(':')[0])).toEqual(['instantOf', 'sha256Of']);
  });

  it('allows type-only imports, constants and imports of other packages', () => {
    const text = [
      "import type { Clock } from '@akasha/core';",
      "import { type Fetcher } from '@akasha/core';",
      "import { MediaMime } from '@akasha/core';",
      "import { z } from 'zod';",
    ].join('\n');
    expect(adapterCoreImportViolationsOf({ file: 'apps/server/src/adapters/box-adapter.ts', text, constantNames: ['MediaMime'] })).toEqual(
      [],
    );
  });

  it('does not check files outside an adapters folder or tests', () => {
    const text = "import { destroyOwnerPreparations } from '@akasha/core';";
    expect(adapterCoreImportViolationsOf({ file: 'apps/server/src/owner-deletion.ts', text, constantNames: [] })).toEqual([]);
    expect(adapterCoreImportViolationsOf({ file: 'apps/server/src/adapters/box-adapter.test.ts', text, constantNames: [] })).toEqual([]);
  });
});

describe('constant names', () => {
  it('collects exported enums and exported values, but not exported functions', () => {
    const text = "export enum Kind { A = 'a' }\nexport const LIMIT = 3;\nexport const makeOf = () => 1;\nexport function runOf() {}";
    expect(constantNamesOf({ sources: [{ file: 'libs/core/src/planted.ts', text }] })).toEqual(['Kind', 'LIMIT']);
  });
});

describe('adapter dependency on another adapter package', () => {
  it('allows an adapter to import the runtime of an accepted adapter package', () => {
    const text = "import { openRouterChunkEdgeExtractorOf } from '@akasha/edge-extractor-openrouter';";
    const adapterDirectories = ['libs/edge-extractor-openrouter'];
    expect(
      adapterDependencyViolationsOf({ file: 'apps/server/src/adapters/edge-adapter.ts', text, constantNames: [], adapterDirectories }),
    ).toEqual([]);
  });
});

describe('the ratchet regeneration', () => {
  it('counts the violations of each rule in each file, owned by path, sorted by file then rule', () => {
    const violations = [
      { file: 'libs/b.ts', rule: Rule.Import, detail: 'x' },
      { file: 'apps/server/src/a.ts', rule: Rule.Processor, detail: 'y' },
      { file: 'libs/b.ts', rule: Rule.Import, detail: 'z' },
      { file: 'libs/b.ts', rule: Rule.Cast, detail: 'w' },
    ];
    expect(ratchetEntriesOf({ violations })).toEqual([
      { file: 'apps/server/src/a.ts', rule: Rule.Processor, owner: 'T', count: 1 },
      { file: 'libs/b.ts', rule: Rule.Cast, owner: 'P', count: 1 },
      { file: 'libs/b.ts', rule: Rule.Import, owner: 'P', count: 2 },
    ]);
  });
});

describe('prompt content in adapters comes from a port parameter', () => {
  const adapterFile = 'apps/server/src/adapters/planted-adapter.ts';
  const visionParameters = 'export function build({ instructions, dataUrl }: { instructions: string; dataUrl: string }) {\n';

  it('allows a multi-part user content whose text parts all come from parameters, with the image part ignored', () => {
    const text = `${visionParameters}  return [{ role: 'user', content: [{ type: 'text', text: instructions }, { type: 'image_url', image_url: { url: dataUrl } }] }];\n}`;
    expect(promptFileViolationsOf({ file: adapterFile, text })).toEqual([]);
  });

  it('flags a multi-part user content with any literal text part, even beside a parameter', () => {
    const text = `${visionParameters}  return [{ role: 'user', content: [{ type: 'text', text: instructions }, { type: 'text', text: 'literal' }] }];\n}`;
    expect(promptFileViolationsOf({ file: adapterFile, text }).length).toBe(1);
  });

  it('flags a multi-part user content whose text part is a template with literal text', () => {
    const text = `${visionParameters}  return [{ role: 'user', content: [{ type: 'text', text: \`literal \${instructions}\` }, { type: 'image_url', image_url: { url: dataUrl } }] }];\n}`;
    expect(promptFileViolationsOf({ file: adapterFile, text }).length).toBe(1);
  });

  it('flags a multi-part user content with a nested array part, and one without any text part', () => {
    const nested = `${visionParameters}  return [{ role: 'user', content: [[{ type: 'text', text: instructions }]] }];\n}`;
    const imageOnly = `${visionParameters}  return [{ role: 'user', content: [{ type: 'image_url', image_url: { url: dataUrl } }] }];\n}`;
    expect(promptFileViolationsOf({ file: adapterFile, text: nested }).length).toBe(1);
    expect(promptFileViolationsOf({ file: adapterFile, text: imageOnly }).length).toBe(1);
  });

  it('flags a literal system or user message content in an adapter', () => {
    const systemText = "export function build() {\n  return [{ role: 'system', content: 'literal' }];\n}";
    const userText = "export function build() {\n  return [{ role: 'user', content: `literal ${1}` }];\n}";
    expect(promptFileViolationsOf({ file: adapterFile, text: systemText }).length).toBe(1);
    expect(promptFileViolationsOf({ file: adapterFile, text: userText }).length).toBe(1);
  });

  it('flags an adapter message whose content is imported from a prompt file, since the adapter must not import prompts', () => {
    const text =
      "import { buildPrompt } from './planted.prompt';\nexport function build() {\n  return [{ role: 'system', content: buildPrompt() }];\n}";
    expect(promptFileViolationsOf({ file: adapterFile, text }).length).toBe(1);
  });

  it('allows adapter message content that is a parameter or a property of a parameter', () => {
    const destructured =
      "export function build({ instructions }: { instructions: string }) {\n  return [{ role: 'system', content: instructions }];\n}";
    const property = "export function build(options: { question: string }) {\n  return [{ role: 'user', content: options.question }];\n}";
    expect(promptFileViolationsOf({ file: adapterFile, text: destructured })).toEqual([]);
    expect(promptFileViolationsOf({ file: adapterFile, text: property })).toEqual([]);
  });
});

describe('adapter barrel import', () => {
  const CLIENT_BARREL = 'libs/client/src/index.ts';
  const CLIENT_ADAPTER = 'libs/client/src/adapters/oauth-client.ts';
  const CLIENT_CONSTANTS = 'libs/client/src/constants.ts';
  const origins = barrelOriginsOf({
    sources: [
      { file: CLIENT_BARREL, text: "export * from './adapters/oauth-client';\nexport { EnvironmentVariable } from './constants';" },
      { file: CLIENT_ADAPTER, text: 'export function oauthClientOf() {}' },
      { file: CLIENT_CONSTANTS, text: 'export enum EnvironmentVariable { Url = "url" }' },
    ],
    manifests: [{ file: 'libs/client/package.json', text: '{"name":"@akasha/client"}' }],
  });

  it('resolves a barrel name to the file it is defined in, through star and named re-exports', () => {
    expect(origins.get('@akasha/client')?.get('oauthClientOf')).toBe(CLIENT_ADAPTER);
    expect(origins.get('@akasha/client')?.get('EnvironmentVariable')).toBe(CLIENT_CONSTANTS);
  });

  it('flags a library or app importing an adapter name through another package barrel', () => {
    const text = "import { oauthClientOf } from '@akasha/client';";
    expect(
      adapterBarrelImportViolationsOf({ file: 'tools/cli/src/session.ts', text, origins, compositionRoots: TEST_COMPOSITION_ROOTS }).length,
    ).toBe(1);
  });

  it('allows type-only imports and names that are not defined in an adapters folder', () => {
    expect(
      adapterBarrelImportViolationsOf({
        file: 'tools/cli/src/session.ts',
        text: "import type { oauthClientOf } from '@akasha/client';",
        origins,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      adapterBarrelImportViolationsOf({
        file: 'tools/cli/src/session.ts',
        text: "import { EnvironmentVariable } from '@akasha/client';",
        origins,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('allows an end-to-end test, which wires the real pieces together', () => {
    const text = "import { oauthClientOf } from '@akasha/client';";
    expect(
      adapterBarrelImportViolationsOf({
        file: 'tools/e2e/src/cli-session.e2e.test.ts',
        text,
        origins,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
  });

  it('allows the composition root, the same package, and a test helper under test/', () => {
    const text = "import { oauthClientOf } from '@akasha/client';";
    expect(
      adapterBarrelImportViolationsOf({ file: 'apps/server/src/index.ts', text, origins, compositionRoots: TEST_COMPOSITION_ROOTS }),
    ).toEqual([]);
    expect(
      adapterBarrelImportViolationsOf({ file: 'libs/client/src/planted.ts', text, origins, compositionRoots: TEST_COMPOSITION_ROOTS }),
    ).toEqual([]);
    expect(
      adapterBarrelImportViolationsOf({ file: 'tools/cli/test/helper.ts', text, origins, compositionRoots: TEST_COMPOSITION_ROOTS }),
    ).toEqual([]);
  });

  it('allows a test with the same name as the adapter, and counts any other test', () => {
    const text = "import { oauthClientOf } from '@akasha/client';";
    expect(
      adapterBarrelImportViolationsOf({
        file: 'tools/cli/src/oauth-client.test.ts',
        text,
        origins,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }),
    ).toEqual([]);
    expect(
      adapterBarrelImportViolationsOf({
        file: 'tools/cli/src/login-command.test.ts',
        text,
        origins,
        compositionRoots: TEST_COMPOSITION_ROOTS,
      }).length,
    ).toBe(1);
  });

  it('allows an esbuild entry point to import the adapter through the barrel, and counts a sibling of it', () => {
    const manifests = [{ file: 'tools/cli/package.json', text: '{}' }];
    const sourceFiles = [
      {
        file: 'tools/cli/docker/run-matrix.ts',
        text: "build({ entryPoints: [join(DOCKER_DIRECTORY, 'scenarios.ts')], bundle: true });",
      },
    ];
    const compositionRoots = compositionRootsOf({ manifests, wranglerConfigs: [], sourceFiles });
    const text = "import { oauthClientOf } from '@akasha/client';";
    expect(adapterBarrelImportViolationsOf({ file: 'tools/cli/docker/scenarios.ts', text, origins, compositionRoots })).toEqual([]);
    expect(adapterBarrelImportViolationsOf({ file: 'tools/cli/docker/groups.ts', text, origins, compositionRoots }).length).toBe(1);
  });
});

describe('http status constant rule', () => {
  const SOURCE = 'apps/server/src/planted.ts';
  const countedOf = ({ file = SOURCE, text }: { file?: string; text: string }): number =>
    httpStatusConstantViolationsOf({ file, text }).length;

  it('counts a local constant named with STATUS whose value is an HTTP status code', () => {
    expect(countedOf({ text: 'const STATUS_POLL_MILLISECONDS = 500;' })).toBe(1);
  });

  it('counts a local constant named with HTTP_ whose value is an HTTP status code', () => {
    expect(countedOf({ text: 'const HTTP_CREATED_CODE = 201;' })).toBe(1);
  });

  it('counts an exported status constant', () => {
    expect(countedOf({ text: 'export const MAX_STATUS_POLLS = 200;' })).toBe(1);
  });

  it('counts a status constant in a test file', () => {
    expect(countedOf({ file: 'apps/server/test/planted.test.ts', text: 'const MAX_STATUS_POLLS = 200;' })).toBe(1);
  });

  it('does not count a constant whose value is outside the HTTP status range', () => {
    expect(countedOf({ text: 'const STATUS_POLL_ATTEMPTS = 1800;' })).toBe(0);
  });

  it('does not count a constant whose name has neither STATUS nor HTTP_', () => {
    expect(countedOf({ text: 'const POLL_ATTEMPTS = 120;' })).toBe(0);
  });

  it('does not count a let binding', () => {
    expect(countedOf({ text: 'let STATUS_POLL_ATTEMPTS = 120;' })).toBe(0);
  });

  it('does not count a constant that is computed rather than a literal', () => {
    expect(countedOf({ text: 'const STATUS_POLL_ATTEMPTS = BASE_ATTEMPTS * 2;' })).toBe(0);
  });

  it('does not count the constants file of libs/core, where the status codes are defined', () => {
    expect(countedOf({ file: 'libs/core/src/constants.ts', text: 'export const HTTP_OK_STATUS_CODE = 200;' })).toBe(0);
  });
});

describe('local type file rule', () => {
  const SOURCE = 'libs/core/src/planted.ts';
  const countedOf = ({ file = SOURCE, text }: { file?: string; text: string }): number => localTypeFileViolationsOf({ file, text }).length;

  it('counts a local object type alias', () => {
    expect(countedOf({ text: 'type Planted = { id: string };' })).toBe(1);
  });

  it('does not count a local alias that is a union of string literals', () => {
    expect(countedOf({ text: "type Kind = 'plain' | 'rich';" })).toBe(0);
  });

  it('counts a local interface', () => {
    expect(countedOf({ text: 'interface Planted { id: string }' })).toBe(1);
  });

  it('counts a local union that has an object member', () => {
    expect(countedOf({ text: 'type Planted = { id: string } | null;' })).toBe(1);
  });

  it('does not count a local union of references only', () => {
    expect(countedOf({ text: 'type Planted = Alpha | Beta;' })).toBe(0);
  });

  it('counts a local intersection that has an object member', () => {
    expect(countedOf({ text: 'type Planted = Base & { id: string };' })).toBe(1);
  });

  it('does not count a local intersection of references only', () => {
    expect(countedOf({ text: 'type Planted = Alpha & Beta;' })).toBe(0);
  });

  it('counts a local Record alias, which is a map shape', () => {
    expect(countedOf({ text: 'type Planted = Record<string, number>;' })).toBe(1);
  });

  it('counts a local union with a Record member', () => {
    expect(countedOf({ text: 'type Planted = Record<Key, string> | null;' })).toBe(1);
  });

  it('does not count a local alias of a named type', () => {
    expect(countedOf({ text: 'type Planted = AuditEntry;' })).toBe(0);
  });

  it('does not count a local alias of a generic instantiation', () => {
    expect(countedOf({ text: 'type Planted = PreparationOutcome<ArrayBuffer>;' })).toBe(0);
  });

  it('does not count a local ReturnType alias', () => {
    expect(countedOf({ text: 'type Planted = ReturnType<typeof make>;' })).toBe(0);
  });

  it('does not count a local typeof alias', () => {
    expect(countedOf({ text: 'type Planted = typeof LIMIT;' })).toBe(0);
  });

  it('does not count a local z.infer alias', () => {
    expect(countedOf({ text: 'type Planted = z.infer<typeof schema>;' })).toBe(0);
  });

  it('does not count a local indexed access alias', () => {
    expect(countedOf({ text: "type Planted = Shape['id'];" })).toBe(0);
  });

  it('does not count a local mapped type alias', () => {
    expect(countedOf({ text: 'type Planted = { [Key in Keys]: string };' })).toBe(0);
  });

  it('does not count a local conditional type alias', () => {
    expect(countedOf({ text: "type Planted = Input extends string ? 'text' : 'other';" })).toBe(0);
  });

  it('does not count an exported type, which the type-file rule covers', () => {
    expect(countedOf({ text: 'export type Planted = { id: string };' })).toBe(0);
  });

  it('exempts a types folder of a source root', () => {
    expect(countedOf({ file: 'libs/core/src/types/planted.types.ts', text: 'type Planted = { id: string };' })).toBe(0);
  });

  it('exempts a port file', () => {
    expect(countedOf({ file: 'libs/core/src/planted-port.ts', text: 'type Planted = { id: string };' })).toBe(0);
  });

  it('exempts a declaration file', () => {
    expect(countedOf({ file: 'libs/core/src/planted.d.ts', text: 'type Planted = { id: string };' })).toBe(0);
  });

  it('exempts a test file', () => {
    expect(countedOf({ file: 'libs/core/src/planted.test.ts', text: 'type Planted = { id: string };' })).toBe(0);
  });
});

describe('duplicate type name rule', () => {
  const countedOf = ({ sources, file }: { sources: { file: string; text: string }[]; file: string }): number => {
    const source = sources.find((candidate) => candidate.file === file);
    if (source === undefined) throw new Error(`no source for ${file}`);
    return duplicateTypeNameViolationsOf({ file, text: source.text, duplicatedKeys: duplicatedTypeNameKeysOf({ sources }) }).length;
  };

  it('counts a type name that another file of the same package also exports, in each declaring file', () => {
    const sources = [
      { file: 'apps/planted/src/a.ts', text: 'export type Planted = { id: string };' },
      { file: 'apps/planted/src/b.ts', text: 'export interface Planted { id: string }' },
    ];
    expect(countedOf({ sources, file: 'apps/planted/src/a.ts' })).toBe(1);
    expect(countedOf({ sources, file: 'apps/planted/src/b.ts' })).toBe(1);
  });

  it('does not count the same name in another package', () => {
    const sources = [
      { file: 'apps/planted/src/a.ts', text: 'export type Planted = { id: string };' },
      { file: 'libs/planted/src/b.ts', text: 'export type Planted = { id: string };' },
    ];
    expect(countedOf({ sources, file: 'apps/planted/src/a.ts' })).toBe(0);
  });

  it('does not count a name exported once', () => {
    const sources = [{ file: 'apps/planted/src/a.ts', text: 'export type Planted = { id: string };' }];
    expect(countedOf({ sources, file: 'apps/planted/src/a.ts' })).toBe(0);
  });

  it('counts a duplicate in a test file too, the same as type-file', () => {
    const sources = [
      { file: 'apps/planted/src/a.ts', text: 'export type Planted = { id: string };' },
      { file: 'apps/planted/test/a.test.ts', text: 'export type Planted = { id: string };' },
    ];
    expect(countedOf({ sources, file: 'apps/planted/test/a.test.ts' })).toBe(1);
  });
});

describe('database access rule', () => {
  const FILE = 'apps/server/src/planted.ts';
  const ROOT = 'apps/server/src/main.ts';
  const ADAPTER_PACKAGE = 'libs/store-sqlite';
  const violationsOf = ({
    file = FILE,
    text,
    compositionRoots = [],
    adapterDirectories = [],
  }: {
    file?: string;
    text: string;
    compositionRoots?: string[];
    adapterDirectories?: string[];
  }) => databaseAccessViolationsOf({ file, text, adapterDirectories, compositionRoots });

  it('flags an SQL function fragment built in a template outside an adapter', () => {
    expect(violationsOf({ text: 'const folded = `lower(${column})`;' })).toEqual([
      { file: FILE, rule: 'database-access', detail: 'lower(' },
    ]);
  });

  it('flags an SQL statement literal outside an adapter', () => {
    expect(violationsOf({ text: "const sql = 'SELECT id FROM boxes';" })).toEqual([
      { file: FILE, rule: 'database-access', detail: 'SELECT' },
    ]);
    expect(violationsOf({ text: 'const sql = `INSERT INTO boxes ${columns}`;' }).length).toBe(1);
    expect(violationsOf({ text: "const sql = 'DELETE FROM facts';" }).length).toBe(1);
    expect(violationsOf({ text: "const sql = 'UPDATE facts SET status = ?';" }).length).toBe(1);
    expect(violationsOf({ text: 'const sql = `id IN (SELECT id FROM sources)`;' }).length).toBe(1);
  });

  it('flags a database type or API reference outside an adapter', () => {
    expect(violationsOf({ text: 'function open(database: D1Database): void {}' })).toEqual([
      { file: FILE, rule: 'database-access', detail: 'D1Database' },
    ]);
    expect(violationsOf({ text: 'const storage = object.storage.sql;' })).toEqual([
      { file: FILE, rule: 'database-access', detail: '.storage.sql' },
    ]);
  });

  it('does not count a prepare call as database access', () => {
    expect(violationsOf({ text: 'const statement = ports.prepare(query);' })).toEqual([]);
  });

  it('lets a composition root name the binding type but not query', () => {
    expect(violationsOf({ file: ROOT, compositionRoots: [ROOT], text: 'const database: D1Database = env.DB;' })).toEqual([]);
    expect(violationsOf({ file: ROOT, compositionRoots: [ROOT], text: "const sql = 'SELECT 1';" }).length).toBe(1);
  });

  it('exempts adapter folders and libs adapter packages', () => {
    expect(violationsOf({ file: 'apps/server/src/adapters/d1.ts', text: "const sql = 'SELECT 1';" })).toEqual([]);
    expect(
      violationsOf({ file: `${ADAPTER_PACKAGE}/src/boxes.ts`, adapterDirectories: [ADAPTER_PACKAGE], text: "const sql = 'SELECT 1';" }),
    ).toEqual([]);
  });

  it('does not exempt an app package that holds the adapter role', () => {
    expect(
      violationsOf({ file: 'apps/server/scripts/cutover.ts', adapterDirectories: ['apps/server'], text: "const sql = 'SELECT 1';" }).length,
    ).toBe(1);
  });

  it('ignores imports and ordinary words', () => {
    expect(violationsOf({ text: "import type { SqlDatabase } from '@akasha/core';" })).toEqual([]);
    expect(violationsOf({ text: "const label = 'Select a box';" })).toEqual([]);
  });
});

describe('composition root wiring', () => {
  const ROOT_FILE = 'tools/planted/src/ports.ts';
  const ADAPTER_IMPORT = "import { wranglerOf } from './adapters/wrangler';";

  it('does not count a root function that only returns adapter factory calls and parameters', () => {
    const text = `${ADAPTER_IMPORT}\nexport function portsOf({ directory }: { directory: string }) {\n  return { inspection: wranglerOf({ directory }), directory };\n}\n`;
    expect(rootContentViolationsOf({ file: ROOT_FILE, text, compositionRoots: [ROOT_FILE] })).toEqual([]);
  });

  it('does not count an arrow root that only returns adapter factory calls', () => {
    const text = `${ADAPTER_IMPORT}\nexport const portsOf = ({ directory }: { directory: string }) => ({ inspection: wranglerOf({ directory }) });\n`;
    expect(rootContentViolationsOf({ file: ROOT_FILE, text, compositionRoots: [ROOT_FILE] })).toEqual([]);
  });

  it('counts a root function with a branch as domain logic', () => {
    const text = `${ADAPTER_IMPORT}\nexport function portsOf({ directory }: { directory: string }) {\n  if (directory === '') return {};\n  return { inspection: wranglerOf({ directory }) };\n}\n`;
    expect(rootContentViolationsOf({ file: ROOT_FILE, text, compositionRoots: [ROOT_FILE] }).length).toBe(1);
  });

  it('counts a root function that calls a business function as domain logic', () => {
    const text = `${ADAPTER_IMPORT}\nexport function portsOf({ directory }: { directory: string }) {\n  return { total: calculateTotal({ directory }) };\n}\n`;
    expect(rootContentViolationsOf({ file: ROOT_FILE, text, compositionRoots: [ROOT_FILE] }).length).toBe(1);
  });
});
