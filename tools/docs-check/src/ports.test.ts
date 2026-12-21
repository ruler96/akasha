import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPOSITORY_ROOT } from './constants';
import { portRowsOf, portsOf, type Port, type PortSource } from './ports';

const CORE_SOURCE_DIRECTORY = join(REPOSITORY_ROOT, 'libs/core/src');
const DECISION_RECORD_PATH = join(REPOSITORY_ROOT, 'docs/adr/0030-dependency-rule-and-composition-root.md');

function coreSourcesOf(): PortSource[] {
  return readdirSync(CORE_SOURCE_DIRECTORY)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => ({ file: `libs/core/src/${name}`, text: readFileSync(join(CORE_SOURCE_DIRECTORY, name), 'utf8') }));
}

function byNameOf(first: Port, second: Port): number {
  return first.name.localeCompare(second.name);
}

describe('ports', () => {
  it('counts a type exported beside a system implementation as a port, and no other type', () => {
    const sources = [
      {
        file: 'libs/core/src/planted.ts',
        text: 'export type Pause = { wait: () => void };\nexport const systemPause: Pause = { wait: () => undefined };\nexport type Shape = { width: number };',
      },
    ];
    expect(portsOf({ sources })).toEqual([{ name: 'Pause', systemName: 'systemPause', file: 'libs/core/src/planted.ts' }]);
  });

  it('lists every libs/core port in the ADR 0030 port table, and no other row', () => {
    const ports = portsOf({ sources: coreSourcesOf() }).sort(byNameOf);
    const rows = portRowsOf({ text: readFileSync(DECISION_RECORD_PATH, 'utf8') }).sort(byNameOf);
    expect(rows).toEqual(ports);
  });
});
