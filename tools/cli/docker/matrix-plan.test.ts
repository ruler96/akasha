import { describe, expect, it } from 'vitest';
import { ScenarioGroup, ToolState } from './groups';
import { CONTEXT_DIRECTORY, CLIENT_MEMORY_LIMIT, EMULATED_CLIENT_MEMORY_LIMIT, EMULATED_LABEL_SUFFIX, NO_FAULTS } from './matrix-constants';
import {
  buildArgumentsOf,
  failuresOf,
  memoryArgumentsOf,
  parseChecks,
  platformArgumentsOf,
  reportLabelOf,
  selectedImagesOf,
  sidecarArgumentsOf,
  slugOf,
  tableOf,
} from './matrix-plan';
import type { GroupResult, MatrixImage } from './matrix-types';

const EMULATED_PLATFORM = 'linux/riscv64';

function imageOf({ label, platform = null }: { label: string; platform?: string | null }): MatrixImage {
  return { label, base: 'node:24-slim', platform, prepare: '', tools: '', toolState: ToolState.Absent, groups: [] };
}

describe('matrix image planning', () => {
  it('passes the platform only when the image pins one', () => {
    expect(platformArgumentsOf({ image: imageOf({ label: 'any' }) })).toEqual([]);
    expect(platformArgumentsOf({ image: imageOf({ label: 'amd', platform: 'linux/amd64' }) })).toEqual(['--platform', 'linux/amd64']);
  });

  it('labels and limits an emulated image, and leaves a native one alone', () => {
    const native = imageOf({ label: 'node-24-slim' });
    const emulated = imageOf({ label: 'node-24-slim', platform: EMULATED_PLATFORM });
    expect(reportLabelOf({ image: native })).toBe('node-24-slim');
    expect(reportLabelOf({ image: emulated })).toBe(`node-24-slim${EMULATED_LABEL_SUFFIX}`);
    expect(memoryArgumentsOf({ image: native })).toEqual(['--memory', CLIENT_MEMORY_LIMIT, '--memory-swap', CLIENT_MEMORY_LIMIT]);
    expect(memoryArgumentsOf({ image: emulated })).toEqual([
      '--memory',
      EMULATED_CLIENT_MEMORY_LIMIT,
      '--memory-swap',
      EMULATED_CLIENT_MEMORY_LIMIT,
    ]);
  });

  it('turns an image label into a container-name slug', () => {
    expect(slugOf({ label: 'node-24-slim+tools' })).toBe('node-24-slim-tools');
  });

  it('builds the image with its base, prepare and tools arguments in the context directory', () => {
    const args = buildArgumentsOf({ image: imageOf({ label: 'node-24-slim' }), tag: 'akasha-matrix:node-24-slim' });
    expect(args).toEqual(
      expect.arrayContaining(['build', '-q', '-t', 'akasha-matrix:node-24-slim', '--build-arg', 'BASE_IMAGE=node:24-slim']),
    );
    expect(args.at(-1)).toBe(CONTEXT_DIRECTORY);
  });

  it('starts the sidecar with the faults of its group', () => {
    const args = sidecarArgumentsOf({ faults: { ...NO_FAULTS, rateLimitedCalls: 2 } });
    expect(args).toContain('FAKE_AKASHA_RATE_LIMITED_CALLS=2');
    expect(args.slice(-2)).toEqual(['node', '/fake/fake-akasha-server.mjs']);
  });
});

describe('matrix selection', () => {
  it('keeps every image without a label, and only the named one with it', () => {
    const images = [imageOf({ label: 'node-24-slim' }), imageOf({ label: 'node-22-alpine' })];
    expect(selectedImagesOf({ images, onlyLabel: undefined })).toEqual(images);
    expect(selectedImagesOf({ images, onlyLabel: 'node-22-alpine' })).toEqual([images[1]]);
  });
});

describe('matrix results', () => {
  it('reads only the result lines of the client output', () => {
    const output = [
      'some log line',
      '{"name":"upload","pass":true,"detail":"ok"}',
      '{"name":"restore","pass":false,"detail":"missing"}',
    ].join('\n');
    expect(parseChecks({ output })).toEqual([
      { name: 'upload', pass: true, detail: 'ok' },
      { name: 'restore', pass: false, detail: 'missing' },
    ]);
  });

  it('tables each image with its passing count per group and a verdict', () => {
    const results: GroupResult[] = [
      { image: 'node-24-slim', group: ScenarioGroup.Cli, checks: [{ name: 'a', pass: true, detail: '' }], problem: null },
      { image: 'node-22-slim', group: ScenarioGroup.Cli, checks: [{ name: 'a', pass: false, detail: 'no' }], problem: null },
      { image: 'node-22-slim', group: ScenarioGroup.Real, checks: [], problem: 'no results' },
    ];
    const lines = tableOf({ results });
    const nativeRow = lines.find((line) => line.startsWith('node-24-slim |'));
    const emulatedRow = lines.find((line) => line.startsWith('node-22-slim |'));
    expect(nativeRow).toContain(' 1/1 ');
    expect(nativeRow?.endsWith(' | PASS')).toBe(true);
    expect(emulatedRow).toContain(' ERROR ');
    expect(emulatedRow?.endsWith(' | FAIL')).toBe(true);
  });

  it('lists the failed checks and the image problems', () => {
    const results: GroupResult[] = [
      { image: 'node-24-slim', group: ScenarioGroup.Cli, checks: [{ name: 'a', pass: false, detail: 'no' }], problem: null },
      { image: 'node-24-slim', group: ScenarioGroup.Real, checks: [], problem: 'no results' },
    ];
    expect(failuresOf({ results })).toEqual([`node-24-slim ${ScenarioGroup.Cli} a: no`, `node-24-slim ${ScenarioGroup.Real}: no results`]);
  });
});
