import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkRepository,
  forbiddenApiViolationsOf,
  importViolationsOf,
  Rule,
  sqlNowViolationsOf,
  systemDefaultViolationsOf,
  type Violation,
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
    expect(systemDefaultViolationsOf({ file: 'apps/server/src/brain-store.ts', text })).toEqual([]);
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

describe('the repository', () => {
  const violations = checkRepository({ root: REPOSITORY_ROOT });

  it('has no import or forbidden-API violation outside the allow-list', () => {
    expect(keysOf({ violations: violations.unallowed })).toEqual([]);
  });

  it('has no system default outside the composition root', () => {
    expect(keysOf({ violations: violations.unallowed.filter(({ rule }) => rule === Rule.SystemDefault) })).toEqual([]);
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
