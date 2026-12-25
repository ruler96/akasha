import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPOSITORY_ROOT } from './constants';
import { portRowsOf, portsOf, type Port, type PortSource } from './ports';

const CORE_SOURCE_DIRECTORY = join(REPOSITORY_ROOT, 'libs/core/src');
const SERVER_ADAPTER_DIRECTORY = join(REPOSITORY_ROOT, 'apps/server/src/adapters');
const TIMING_ADAPTER_DIRECTORY = join(REPOSITORY_ROOT, 'libs/timing/src/adapters');
const DECISION_RECORD_PATH = join(REPOSITORY_ROOT, 'docs/adr/0030-dependency-rule-and-composition-root.md');

function sourcesIn({
  directory,
  relative,
  matches,
}: {
  directory: string;
  relative: string;
  matches: (name: string) => boolean;
}): PortSource[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && matches(name))
    .map((name) => ({ file: `${relative}/${name}`, text: readFileSync(join(directory, name), 'utf8') }));
}

function portSourcesOf(): PortSource[] {
  return [
    ...sourcesIn({ directory: CORE_SOURCE_DIRECTORY, relative: 'libs/core/src', matches: () => true }),
    ...sourcesIn({
      directory: SERVER_ADAPTER_DIRECTORY,
      relative: 'apps/server/src/adapters',
      matches: (name) => name.endsWith('-adapter.ts'),
    }),
    ...sourcesIn({
      directory: TIMING_ADAPTER_DIRECTORY,
      relative: 'libs/timing/src/adapters',
      matches: (name) => name.endsWith('-adapter.ts'),
    }),
  ];
}

function byNameOf(first: Port, second: Port): number {
  return first.name.localeCompare(second.name);
}

describe('ports', () => {
  it('counts a libs/core type whose system implementation lives in an adapter, and no other type', () => {
    const sources = [
      {
        file: 'libs/core/src/pause.ts',
        text: 'export type Pause = { wait: () => Promise<void> };\nexport type Shape = { width: number };',
      },
      { file: 'apps/server/src/adapters/pause-adapter.ts', text: 'export const systemPause: Pause = { wait: () => Promise.resolve() };' },
    ];
    expect(portsOf({ sources })).toEqual([{ name: 'Pause', systemName: 'systemPause', file: 'libs/core/src/pause.ts' }]);
  });

  it('counts a libs/core type whose system implementation is a factory in an adapter', () => {
    const sources = [
      { file: 'libs/core/src/pause.ts', text: 'export type Pause = { wait: () => Promise<void> };' },
      {
        file: 'libs/timing/src/adapters/pause-adapter.ts',
        text: 'export function systemPauseOf(): Pause { return { wait: () => Promise.resolve() }; }',
      },
    ];
    expect(portsOf({ sources })).toEqual([{ name: 'Pause', systemName: 'systemPauseOf', file: 'libs/core/src/pause.ts' }]);
  });

  it('counts a type exported beside a system implementation as a port, and no other type', () => {
    const sources = [
      {
        file: 'libs/core/src/planted.ts',
        text: 'export type Pause = { wait: () => void };\nexport const systemPause: Pause = { wait: () => undefined };\nexport type Shape = { width: number };',
      },
    ];
    expect(portsOf({ sources })).toEqual([{ name: 'Pause', systemName: 'systemPause', file: 'libs/core/src/planted.ts' }]);
  });

  it('counts a libs/core type whose system implementation is an exported function in an adapter', () => {
    const sources = [
      { file: 'libs/core/src/pause.ts', text: 'export type Pause = { wait: () => Promise<void> };' },
      {
        file: 'apps/server/src/adapters/pause-adapter.ts',
        text: 'export function systemPause({ wait }: { wait: number }): Promise<void> {}',
      },
    ];
    expect(portsOf({ sources })).toEqual([{ name: 'Pause', systemName: 'systemPause', file: 'libs/core/src/pause.ts' }]);
  });

  it('lists every libs/core port in the ADR 0030 port table, and no other row', () => {
    const ports = portsOf({ sources: portSourcesOf() }).sort(byNameOf);
    const rows = portRowsOf({ text: readFileSync(DECISION_RECORD_PATH, 'utf8') }).sort(byNameOf);
    expect(rows).toEqual(ports);
  });
});
