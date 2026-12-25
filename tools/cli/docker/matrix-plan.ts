import {
  CERTIFICATE_DIRECTORY,
  CLIENT_MEMORY_LIMIT,
  CONTEXT_DIRECTORY,
  EMULATED_CLIENT_MEMORY_LIMIT,
  EMULATED_LABEL_SUFFIX,
  HOST_PLATFORM_BY_ARCHITECTURE,
  NETWORK_NAME,
  RESULT_LINE_PREFIX,
  SERVER_ALIAS,
  SIDECAR_DIRECTORY,
  SIDECAR_IMAGE,
  SIDECAR_NAME,
  SIDECAR_PORT,
  TABLE_SEPARATOR,
} from './matrix-constants';
import { ScenarioGroup, type CheckResult } from './groups';
import type { Faults, GroupResult, MatrixImage } from './matrix-types';

export function platformArgumentsOf({ image }: { image: MatrixImage }): string[] {
  return image.platform === null ? [] : ['--platform', image.platform];
}

function isEmulatedOf({ image }: { image: MatrixImage }): boolean {
  return image.platform !== null && image.platform !== HOST_PLATFORM_BY_ARCHITECTURE[process.arch];
}

export function memoryArgumentsOf({ image }: { image: MatrixImage }): string[] {
  const limit = isEmulatedOf({ image }) ? EMULATED_CLIENT_MEMORY_LIMIT : CLIENT_MEMORY_LIMIT;
  return ['--memory', limit, '--memory-swap', limit];
}

export function reportLabelOf({ image }: { image: MatrixImage }): string {
  return isEmulatedOf({ image }) ? `${image.label}${EMULATED_LABEL_SUFFIX}` : image.label;
}

export function slugOf({ label }: { label: string }): string {
  return label.replace(/[^a-z0-9]+/g, '-');
}

export function parseChecks({ output }: { output: string }): CheckResult[] {
  return output
    .split('\n')
    .filter((line) => line.startsWith(RESULT_LINE_PREFIX))
    .map((line) => JSON.parse(line) as CheckResult);
}

export function tableOf({ results }: { results: GroupResult[] }): string[] {
  const labels = [...new Set(results.map((result) => result.image))];
  const groups = Object.values(ScenarioGroup);
  const header = ['image', ...groups, 'verdict'].join(TABLE_SEPARATOR);
  const rows = labels.map((label) => {
    const cells = groups.map((group) => {
      const result = results.find((candidate) => candidate.image === label && candidate.group === group);
      if (result === undefined) return '-';
      const passing = result.checks.filter((check) => check.pass).length;
      if (result.problem !== null) return 'ERROR';
      return `${passing}/${result.checks.length}`;
    });
    const isPassing = results
      .filter((result) => result.image === label)
      .every((result) => result.problem === null && result.checks.every((check) => check.pass));
    return [label, ...cells, isPassing ? 'PASS' : 'FAIL'].join(TABLE_SEPARATOR);
  });
  return [header, ...rows];
}

export function failuresOf({ results }: { results: GroupResult[] }): string[] {
  return results.flatMap((result) => [
    ...(result.problem === null ? [] : [`${result.image} ${result.group}: ${result.problem}`]),
    ...result.checks.filter((check) => !check.pass).map((check) => `${result.image} ${result.group} ${check.name}: ${check.detail}`),
  ]);
}

export function buildArgumentsOf({ image, tag }: { image: MatrixImage; tag: string }): string[] {
  return [
    'build',
    '-q',
    '-t',
    tag,
    ...platformArgumentsOf({ image }),
    '--build-arg',
    `BASE_IMAGE=${image.base}`,
    '--build-arg',
    `PREPARE_COMMAND=${image.prepare}`,
    '--build-arg',
    `TOOLS_COMMAND=${image.tools}`,
    CONTEXT_DIRECTORY,
  ];
}

export function sidecarArgumentsOf({ faults }: { faults: Faults }): string[] {
  return [
    'run',
    '-d',
    '--name',
    SIDECAR_NAME,
    '--network',
    NETWORK_NAME,
    '--network-alias',
    SERVER_ALIAS,
    '-v',
    `${SIDECAR_DIRECTORY}:/fake:ro`,
    '-v',
    `${CERTIFICATE_DIRECTORY}:/certs:ro`,
    '-e',
    `FAKE_AKASHA_PORT=${SIDECAR_PORT}`,
    '-e',
    'FAKE_AKASHA_CERT=/certs/cert.pem',
    '-e',
    'FAKE_AKASHA_KEY=/certs/key.pem',
    '-e',
    `FAKE_AKASHA_RATE_LIMITED_CALLS=${faults.rateLimitedCalls}`,
    '-e',
    `FAKE_AKASHA_RETRY_AFTER=${faults.retryAfter}`,
    '-e',
    `FAKE_AKASHA_DELAY_MILLISECONDS=${faults.delayMilliseconds}`,
    '-e',
    `FAKE_AKASHA_FAIL_PART_ONCE=${faults.failPartOnce}`,
    '-e',
    `FAKE_AKASHA_EXPIRE_AFTER_BATCHES=${faults.expireAfterBatches}`,
    '-e',
    `FAKE_AKASHA_NON_JSON=${faults.nonJson}`,
    '-e',
    `FAKE_AKASHA_DROP_IMPORT_BATCH=${faults.dropImportBatch}`,
    '-e',
    `FAKE_AKASHA_LARGE_MEDIA_BYTES=${faults.largeMediaBytes}`,
    '-e',
    `FAKE_AKASHA_CORRUPT_MEDIA=${faults.corruptMedia}`,
    SIDECAR_IMAGE,
    'node',
    '/fake/fake-akasha-server.mjs',
  ];
}

export function selectedImagesOf({ images, onlyLabel }: { images: MatrixImage[]; onlyLabel: string | undefined }): MatrixImage[] {
  return images.filter((image) => onlyLabel === undefined || image.label === onlyLabel);
}
