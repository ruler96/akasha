import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SymlinkPolicy } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { REPOSITORY_ROOT } from './constants';
import { portRowsOf, portsOf } from './ports';
import type { PortEntry, PortSource } from './types/ports.types';

const CORE_SOURCE_DIRECTORY = join(REPOSITORY_ROOT, 'libs/core/src');
const SERVER_ADAPTER_DIRECTORY = join(REPOSITORY_ROOT, 'apps/server/src/adapters');
const TIMING_ADAPTER_DIRECTORY = join(REPOSITORY_ROOT, 'libs/timing/src/adapters');
const DECISION_RECORD_PATH = join(REPOSITORY_ROOT, 'docs/adr/0030-dependency-rule-and-composition-root.md');

const fileSystem = nodeFileSystemOf();

async function sourcesIn({
  directory,
  relative,
  matches,
}: {
  directory: string;
  relative: string;
  matches: (name: string) => boolean;
}): Promise<PortSource[]> {
  const names = (await fileSystem.listNames({ path: directory })).filter(
    (name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && matches(name),
  );
  return Promise.all(
    names.map(async (name) => ({
      file: `${relative}/${name}`,
      text: await fileSystem.readText({ path: join(directory, name), symlinkPolicy: SymlinkPolicy.Follow }),
    })),
  );
}

async function portSourcesOf(): Promise<PortSource[]> {
  return [
    ...(await sourcesIn({ directory: CORE_SOURCE_DIRECTORY, relative: 'libs/core/src', matches: () => true })),
    ...(await sourcesIn({
      directory: SERVER_ADAPTER_DIRECTORY,
      relative: 'apps/server/src/adapters',
      matches: (name) => name.endsWith('-adapter.ts'),
    })),
    ...(await sourcesIn({
      directory: TIMING_ADAPTER_DIRECTORY,
      relative: 'libs/timing/src/adapters',
      matches: (name) => name.endsWith('-adapter.ts'),
    })),
  ];
}

function byNameOf(first: PortEntry, second: PortEntry): number {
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

  it('lists every libs/core port in the ADR 0030 port table, and no other row', async () => {
    const ports = portsOf({ sources: await portSourcesOf() }).sort(byNameOf);
    const rows = portRowsOf({
      text: await fileSystem.readText({ path: DECISION_RECORD_PATH, symlinkPolicy: SymlinkPolicy.Follow }),
    }).sort(byNameOf);
    expect(rows).toEqual(ports);
  });
});
