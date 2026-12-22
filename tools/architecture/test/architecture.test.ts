import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkRepository,
  forbiddenApiViolationsOf,
  hostViolationsOf,
  importViolationsOf,
  manifestViolationsOf,
  networkViolationsOf,
  adapterFileViolationsOf,
  rootContentViolationsOf,
  processorImportViolationsOf,
  promptFileViolationsOf,
  Rule,
  runtimeDependencyViolationsOf,
  sqlNowViolationsOf,
  systemDefaultViolationsOf,
  type Violation,
  vendorNameViolationsOf,
} from '../src/rules';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const ALLOW_LIST_PATH = join(REPOSITORY_ROOT, 'tools/architecture/allow-list.json');
const ADR_DIRECTORY = join(REPOSITORY_ROOT, 'docs/adr');
const MAXIMUM_ALLOW_LIST_ENTRIES = 9;

function keysOf({ violations }: { violations: Violation[] }): string[] {
  return violations.map(({ file, rule, detail }) => `${file} ${rule} ${detail}`);
}

describe('import direction rule', () => {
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
    expect(forbiddenApiViolationsOf({ file: 'libs/core/src/planted.ts', text: line }).length).toBe(1);
  });

  it('flags a forbidden call in a plain apps/server file', () => {
    expect(forbiddenApiViolationsOf({ file: 'apps/server/src/planted.ts', text: 'const at = Date.now();' }).length).toBe(1);
  });

  it.each(['tools/cli/src/planted.ts', 'apps/media-container/src/planted.ts', 'apps/future-app/src/planted.ts'])(
    'flags a forbidden call in a plain file under %s',
    (file) => {
      expect(forbiddenApiViolationsOf({ file, text: 'const at = Date.now();' }).length).toBe(1);
    },
  );

  it('allows the same calls in a node adapters file', () => {
    expect(forbiddenApiViolationsOf({ file: 'tools/cli/src/node-adapters.ts', text: 'const at = Date.now();' })).toEqual([]);
  });

  it('allows the same calls in an adapter file', () => {
    expect(forbiddenApiViolationsOf({ file: 'libs/jev-client/src/jev-client.ts', text: 'await fetch(url);' })).toEqual([]);
    expect(forbiddenApiViolationsOf({ file: 'apps/server/src/media-blob-store.ts', text: 'const db = env.MEDIA;' })).toEqual([]);
  });

  it('allows the same calls in the composition root', () => {
    expect(forbiddenApiViolationsOf({ file: 'apps/server/src/index.ts', text: 'await fetch(url); const db = env.DIRECTORY;' })).toEqual([]);
  });

  it('ignores commented-out code', () => {
    expect(forbiddenApiViolationsOf({ file: 'libs/core/src/planted.ts', text: '// const at = Date.now();' })).toEqual([]);
  });

  it('ignores the test files', () => {
    expect(forbiddenApiViolationsOf({ file: 'libs/core/test/planted.test.ts', text: 'const at = Date.now();' })).toEqual([]);
  });
});

describe('system default rule', () => {
  it('flags a parameter that defaults to a system implementation outside the composition root', () => {
    const text = 'export function saveChallenge({ clock = systemClock, random = systemRandom }: { clock?: Clock; random?: Random }) {}';
    expect(systemDefaultViolationsOf({ file: 'apps/server/src/challenges.ts', text })).toEqual([
      { file: 'apps/server/src/challenges.ts', rule: Rule.SystemDefault, detail: 'clock = systemClock' },
      { file: 'apps/server/src/challenges.ts', rule: Rule.SystemDefault, detail: 'random = systemRandom' },
    ]);
  });

  it('allows the default in the composition roots', () => {
    const text = 'export function build({ clock = systemClock }: { clock?: Clock }) {}';
    expect(systemDefaultViolationsOf({ file: 'apps/server/src/index.ts', text })).toEqual([]);
    expect(systemDefaultViolationsOf({ file: 'apps/server/src/brain-store.ts', text }).length).toBe(1);
  });

  it('allows a system implementation assigned to a constant, and the export that defines it', () => {
    expect(systemDefaultViolationsOf({ file: 'apps/server/src/challenges.ts', text: 'const clock = systemClock;' })).toEqual([]);
    expect(
      systemDefaultViolationsOf({ file: 'libs/core/src/clock.ts', text: 'export const systemClock: Clock = { now: () => 1 };' }),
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

  it('allows fetch in a file that a registered processor declares', () => {
    expect(networkViolationsOf({ file: 'libs/jev-client/src/jev-client.ts', text: 'await fetch(url);' })).toEqual([]);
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

describe('processor import rule', () => {
  it('flags the TypeSafe client imported outside the composition root', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(processorImportViolationsOf({ file: 'apps/server/src/planted.ts', text }).length).toBe(1);
  });

  it('flags the TypeSafe client imported from a library or a tool', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(processorImportViolationsOf({ file: 'libs/client/src/planted.ts', text }).length).toBe(1);
    expect(processorImportViolationsOf({ file: 'tools/benchmark/src/planted.ts', text }).length).toBe(1);
  });

  it('allows the TypeSafe client in the composition root and in the processor adapter', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(processorImportViolationsOf({ file: 'apps/server/src/index.ts', text })).toEqual([]);
    expect(processorImportViolationsOf({ file: 'apps/server/src/brain-store.ts', text }).length).toBe(1);
    expect(processorImportViolationsOf({ file: 'apps/server/src/typesafe-jev-verifier-adapter.ts', text })).toEqual([]);
  });

  it('flags an adapter imported from anything but a composition root', () => {
    const text = "import { estimateVerifyUsd } from './import-cost-adapter';";
    expect(processorImportViolationsOf({ file: 'tools/cli/src/planted.ts', text }).length).toBe(1);
    expect(processorImportViolationsOf({ file: 'tools/cli/src/main.ts', text })).toEqual([]);
  });

  it('ignores the test files', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(processorImportViolationsOf({ file: 'tools/e2e/src/planted.test.ts', text })).toEqual([]);
  });

  it('flags a processor import from a file that is only named like an adapter', () => {
    const text = "import { runJev } from '@akasha/jev-client';";
    expect(processorImportViolationsOf({ file: 'apps/server/src/planted-client.ts', text }).length).toBe(1);
  });
});

describe('composition root content', () => {
  it('flags a function, an enum, a value or a plain class exported from a root', () => {
    expect(rootContentViolationsOf({ file: 'apps/server/src/index.ts', text: 'export function build() {}' }).length).toBe(1);
    expect(rootContentViolationsOf({ file: 'apps/server/src/config.ts', text: 'export enum Planted { A = "a" }' }).length).toBe(1);
    expect(rootContentViolationsOf({ file: 'apps/server/src/index.ts', text: 'export const planted = 1;' }).length).toBe(1);
    expect(rootContentViolationsOf({ file: 'apps/server/src/index.ts', text: 'export class Planted extends Error {}' }).length).toBe(1);
  });

  it('allows the Durable Object and worker classes, re-exports, default exports and types', () => {
    const durable = 'export class BrainStore extends DurableObject<Cloudflare.Env> {}';
    const subclass = 'export class BrainStore extends CoreBrainStore {}';
    expect(rootContentViolationsOf({ file: 'apps/server/e2e/worker.ts', text: durable })).toEqual([]);
    expect(rootContentViolationsOf({ file: 'apps/server/src/index.ts', text: subclass })).toEqual([]);
    expect(
      rootContentViolationsOf({ file: 'apps/server/src/index.ts', text: "export { createApplication } from './application';" }),
    ).toEqual([]);
    expect(rootContentViolationsOf({ file: 'apps/server/src/index.ts', text: 'export default { fetch() {} };' })).toEqual([]);
    expect(rootContentViolationsOf({ file: 'apps/server/src/index.ts', text: 'export type Grant = { role: string };' })).toEqual([]);
  });

  it('allows a function that takes the binding environment, and only that', () => {
    const reader = 'export function operatorTokenOf({ env }: { env: Cloudflare.Env }): string | undefined { return env.OPERATOR_TOKEN; }';
    expect(rootContentViolationsOf({ file: 'apps/server/src/config.ts', text: reader })).toEqual([]);
    expect(
      rootContentViolationsOf({
        file: 'apps/server/src/index.ts',
        text: 'export function createApplication({ origin }: { origin: string }) {}',
      }).length,
    ).toBe(1);
  });

  it('checks no file outside the composition roots', () => {
    expect(rootContentViolationsOf({ file: 'apps/server/src/planted.ts', text: 'export function build() {}' })).toEqual([]);
  });
});

describe('exemptions per rule', () => {
  it('never exempts a libs/core file from forbidden APIs by its filename', () => {
    expect(forbiddenApiViolationsOf({ file: 'libs/core/src/clock-adapter.ts', text: 'const at = Date.now();' }).length).toBe(1);
    expect(forbiddenApiViolationsOf({ file: 'libs/core/src/planted-client.ts', text: "await fetch('https://example.com');" }).length).toBe(
      1,
    );
  });

  it('keeps brain-store and the CLI entry point out of the forbidden-API exemption', () => {
    expect(forbiddenApiViolationsOf({ file: 'apps/server/src/brain-store.ts', text: 'const at = Date.now();' }).length).toBe(1);
    expect(forbiddenApiViolationsOf({ file: 'apps/server/src/brain-store.ts', text: "await fetch('https://example.com');" }).length).toBe(
      1,
    );
    expect(forbiddenApiViolationsOf({ file: 'tools/cli/src/main.ts', text: 'const at = Date.now();' }).length).toBe(1);
  });

  it('lets only the CLI entry point import an adapter outside the composition roots', () => {
    const text = "import { estimateVerifyUsd } from './import-cost-adapter';";
    expect(processorImportViolationsOf({ file: 'tools/cli/src/main.ts', text })).toEqual([]);
    expect(processorImportViolationsOf({ file: 'apps/server/src/brain-store.ts', text }).length).toBe(1);
  });
});

describe('adapter files', () => {
  it('flags an adapter file under libs/core', () => {
    expect(adapterFileViolationsOf({ file: 'libs/core/src/planted-adapter.ts', text: 'export function plantedOf() {}' }).length).toBe(1);
  });

  it('flags an adapter file outside apps, tools and the adapter package', () => {
    expect(adapterFileViolationsOf({ file: 'libs/client/src/planted-adapter.ts', text: 'export function plantedOf() {}' }).length).toBe(1);
    expect(adapterFileViolationsOf({ file: 'apps/server/src/planted-adapter.ts', text: 'export function plantedOf() {}' })).toEqual([]);
    expect(adapterFileViolationsOf({ file: 'libs/jev-client/src/planted-adapter.ts', text: 'export function plantedOf() {}' })).toEqual([]);
  });

  it('flags an adapter file that exports anything but a factory function', () => {
    expect(adapterFileViolationsOf({ file: 'apps/server/src/planted-adapter.ts', text: 'export class Planted {}' }).length).toBe(1);
    expect(adapterFileViolationsOf({ file: 'apps/server/src/planted-adapter.ts', text: 'export const planted = 1;' }).length).toBe(1);
    expect(adapterFileViolationsOf({ file: 'apps/server/src/planted-adapter.ts', text: 'export enum Planted { A = "a" }' }).length).toBe(1);
    expect(
      adapterFileViolationsOf({ file: 'apps/server/src/planted-adapter.ts', text: "export { runJev } from '@akasha/jev-client';" }).length,
    ).toBe(1);
  });

  it('allows an adapter file that exports only factory functions and types', () => {
    const text = 'export type PlantedOptions = { url: string };\nexport function plantedOf({ url }: PlantedOptions) { return url; }';
    expect(adapterFileViolationsOf({ file: 'apps/server/src/planted-adapter.ts', text })).toEqual([]);
  });
});

describe('the repository', () => {
  const violations = checkRepository({ root: REPOSITORY_ROOT });

  it('has no import or forbidden-API violation outside the allow-list', () => {
    expect(keysOf({ violations: violations.unallowed })).toEqual([]);
  });

  it('has no system default outside the composition root', () => {
    expect(keysOf({ violations: violations.unallowed.filter(({ rule }) => rule === Rule.SystemDefault) })).toEqual([]);
  });

  it('has no prompt outside a prompt file', () => {
    expect(keysOf({ violations: violations.unallowed.filter(({ rule }) => rule === Rule.PromptFile) })).toEqual([]);
  });

  it('has no SQL clock read outside the allow-list', () => {
    expect(keysOf({ violations: violations.unallowed.filter(({ rule }) => rule === Rule.SqlNow) })).toEqual([]);
  });

  it('keeps every allow-list entry tied to a violation that still exists', () => {
    expect(violations.staleEntries).toEqual([]);
  });

  it('keeps the ratchet equal to the allow-list length', () => {
    const allowList = JSON.parse(readFileSync(ALLOW_LIST_PATH, 'utf8')) as unknown[];
    expect(allowList.length).toBe(MAXIMUM_ALLOW_LIST_ENTRIES);
  });

  it('gives every allow-list entry an ADR that exists', () => {
    const allowList = JSON.parse(readFileSync(ALLOW_LIST_PATH, 'utf8')) as { adr: string }[];
    const missing = allowList.filter(({ adr }) => !existsAdr({ adr }));
    expect(missing).toEqual([]);
  });
});

function existsAdr({ adr }: { adr: string }): boolean {
  return readdirSync(ADR_DIRECTORY).some((name) => name.startsWith(`${adr}-`));
}

describe('vendor names in the core', () => {
  it('flags a registered processor name in an identifier of libs/core', () => {
    const violations = vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: 'export const client = new TypeSafeClient();' });
    expect(violations.length).toBe(1);
  });

  it('flags a registered processor name in a string of libs/core', () => {
    const violations = vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: "export const label = 'Cloudflare Workers AI';" });
    expect(violations.length).toBe(1);
  });

  it('flags a registered processor host in a string of libs/core', () => {
    const violations = vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: "export const host = 'api.typesafe.ai';" });
    expect(violations.length).toBe(1);
  });

  it('flags the registered container host only when it is the whole string', () => {
    expect(vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: "export const host = 'container';" }).length).toBe(1);
    expect(vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: 'export const containerId = 1;' })).toEqual([]);
  });

  it('flags a vendor or model name from the token list in libs/core', () => {
    expect(
      vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: "export const example = 'for example claude-app';" }).length,
    ).toBe(1);
    expect(
      vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: 'export const provider = new OpenRouterClient();' }).length,
    ).toBe(1);
    expect(vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: "export const label = 'Durable Object';" }).length).toBe(1);
  });

  it('flags the container identifier only when it is the whole name', () => {
    expect(vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: 'export const container = 1;' }).length).toBe(1);
    expect(vendorNameViolationsOf({ file: 'libs/core/src/planted.ts', text: 'export const containerId = 1;' })).toEqual([]);
  });

  it('ignores core tests and other packages', () => {
    const text = 'export const client = new TypeSafeClient();';
    expect(vendorNameViolationsOf({ file: 'libs/core/src/planted.test.ts', text })).toEqual([]);
    expect(vendorNameViolationsOf({ file: 'libs/client/src/planted.ts', text })).toEqual([]);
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
      file: 'apps/server/src/planted.prompt.ts',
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

  it('allows a user message whose content is a local variable', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.ts',
      text: "const messages = [{ role: 'user', content: text }];",
    });
    expect(violations).toEqual([]);
  });

  it('flags a prompt file importing a module that is not constants or types', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/planted.prompt.ts',
      text: "import { PERSONA } from './persona';\nexport const text = `${PERSONA}`;",
    });
    expect(violations.length).toBe(1);
  });

  it('allows a prompt file importing constants, core and types', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/planted.prompt.ts',
      text: "import { LIMIT } from './constants';\nimport { Domain } from '@akasha/core';\nimport type { Item } from './input';\nexport const text = `${LIMIT} ${Domain.Work}`;",
    });
    expect(violations).toEqual([]);
  });

  it('flags a prompt file exporting a value that is not text', () => {
    const violations = promptFileViolationsOf({ file: 'tools/benchmark/src/planted.prompt.ts', text: 'export const limit = 5;' });
    expect(violations.length).toBe(1);
  });

  it('allows a prompt file exporting text, objects of text and functions', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/planted.prompt.ts',
      text: "export const first = 'x';\nexport const second = { label: 'y' };\nexport function third({ name }: { name: string }): string { return `${name}`; }",
    });
    expect(violations).toEqual([]);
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
    const violations = promptFileViolationsOf({ file: 'tools/benchmark/src/planted.prompt.ts', text: "export * from './persona';" });
    expect(violations.length).toBe(1);
  });

  it('flags a prompt file with a default export', () => {
    const violations = promptFileViolationsOf({ file: 'tools/benchmark/src/planted.prompt.ts', text: "export default 'text';" });
    expect(violations.length).toBe(1);
  });

  it('flags a prompt file that loads a module dynamically', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/planted.prompt.ts',
      text: "export function load() { return import('./persona'); }",
    });
    expect(violations.length).toBe(1);
  });

  it('flags an exported prompt whose template calls a function', () => {
    const violations = promptFileViolationsOf({
      file: 'tools/benchmark/src/planted.prompt.ts',
      text: 'export const stamp = `${Date.now()}`;',
    });
    expect(violations.length).toBe(1);
  });

  it('allows a prompt file importing a module whose name ends in constants', () => {
    const violations = promptFileViolationsOf({
      file: 'apps/server/src/planted.prompt.ts',
      text: "import { LIMIT } from './harness-constants';\nexport const text = `${LIMIT}`;",
    });
    expect(violations).toEqual([]);
  });
});
