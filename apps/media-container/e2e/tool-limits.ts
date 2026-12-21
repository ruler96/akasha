import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  CORRUPT_FILL_BYTE,
  CORRUPT_VIDEO_BYTES,
  CORRUPT_VIDEO_TIMES_FRACTION,
  FIXTURE_DIRECTORY_IN_CONTAINER,
  FixtureName,
  IMAGE_TAG,
  OUTPUT_CAP_REASON,
  PROBE_BUNDLE_PATH_IN_CONTAINER,
  ProbeScenario,
  SIGKILL_BOUND_MILLISECONDS,
} from './tool-limits-constants';

const execute = promisify(execFile);
const EXPECTED_MIME_PNG = 'image/png';
const EXPECTED_MIME_JPEG = 'image/jpeg';
const PDF_PAGE_COUNT = 3;
const PAGE_COLORS = ['red', 'green', 'blue'];
const PAGE_SIZE = '400x500';
const PAGE_CONTENT_MARKER = Buffer.from('400 0 0 500 0 0 cm');
const PROBE_LAST_LINE_INDEX = -1;
const PROBE_CONTAINER_NAME_PREFIX = 'akasha-tool-limits';

type Stopped = { kind: string; elapsedMilliseconds: number };
type ProbeResults = Record<ProbeScenario, Stopped | string | string[]>;

async function generateFixtures(directory: string): Promise<void> {
  const video = join(directory, FixtureName.Video);
  await execute('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=160x120:rate=5',
    '-t',
    '90',
    '-c:v',
    'libx264',
    '-g',
    '10',
    '-pix_fmt',
    'yuv420p',
    video,
  ]);
  const original = await readFile(video);
  const corrupted = Buffer.from(original);
  const start = Math.floor(original.length * CORRUPT_VIDEO_TIMES_FRACTION);
  corrupted.fill(CORRUPT_FILL_BYTE, start, start + CORRUPT_VIDEO_BYTES);
  await writeFile(join(directory, FixtureName.CorruptVideo), corrupted);
  const pages = PAGE_COLORS.map((color, index) => ({ color, path: join(directory, `page-${index + 1}.png`) }));
  await Promise.all(pages.map(({ color, path }) => execute('magick', ['-size', PAGE_SIZE, `xc:${color}`, path])));
  const pdf = join(directory, FixtureName.Pdf);
  await execute('magick', [...pages.map(({ path }) => path), pdf]);
  const document = await readFile(pdf);
  const first = document.indexOf(PAGE_CONTENT_MARKER);
  const second = document.indexOf(PAGE_CONTENT_MARKER, first + PAGE_CONTENT_MARKER.length);
  const streamStart = document.indexOf('stream', second) + 'stream'.length;
  const streamEnd = document.indexOf('endstream', streamStart);
  const broken = Buffer.from(document);
  broken.fill(CORRUPT_FILL_BYTE, streamStart, streamEnd);
  await writeFile(join(directory, FixtureName.CorruptPdf), broken);
}

async function buildImage(): Promise<void> {
  await execute('pnpm', ['run', 'build']);
  await execute('pnpm', [
    'exec',
    'esbuild',
    'e2e/tool-limits-probe.ts',
    '--bundle',
    '--platform=node',
    '--format=esm',
    '--target=node24',
    '--outfile=dist/tool-limits-probe.mjs',
  ]);
  await execute('docker', ['build', '--build-arg', `PLATFORM=${nativePlatform()}`, '-t', IMAGE_TAG, '-f', 'Dockerfile', '.'], {
    maxBuffer: 64 * 1024 * 1024,
  });
}

function nativePlatform(): string {
  return process.arch === 'arm64' ? 'linux/arm64' : 'linux/amd64';
}

async function runProbe({ directory }: { directory: string }): Promise<ProbeResults> {
  const { stdout } = await execute(
    'docker',
    [
      'run',
      '--rm',
      '--name',
      `${PROBE_CONTAINER_NAME_PREFIX}-${Date.now()}`,
      '--entrypoint',
      'node',
      '-v',
      `${join(process.cwd(), 'dist/tool-limits-probe.mjs')}:${PROBE_BUNDLE_PATH_IN_CONTAINER}:ro`,
      '-v',
      `${directory}:${FIXTURE_DIRECTORY_IN_CONTAINER}:ro`,
      IMAGE_TAG,
      PROBE_BUNDLE_PATH_IN_CONTAINER,
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const lastLine = stdout.trim().split('\n').at(PROBE_LAST_LINE_INDEX);
  if (lastLine === undefined) throw new Error('the probe printed nothing');
  return JSON.parse(lastLine) as ProbeResults;
}

function isStopped(value: Stopped | string | string[]): value is Stopped {
  return typeof value === 'object' && !Array.isArray(value);
}

function checksOf(results: ProbeResults): { name: string; passed: boolean; detail: string }[] {
  const ignores = results[ProbeScenario.IgnoresTermination];
  const holds = results[ProbeScenario.HoldsOutput];
  const oversized = results[ProbeScenario.OversizedOutput];
  const video = results[ProbeScenario.CorruptVideo];
  const pdf = results[ProbeScenario.CorruptPdf];
  const stoppedWithinBound = (value: Stopped | string | string[]) =>
    isStopped(value) && value.kind === 'timed-out' && value.elapsedMilliseconds < SIGKILL_BOUND_MILLISECONDS;
  return [
    { name: 'command ignoring SIGTERM is killed', passed: stoppedWithinBound(ignores), detail: JSON.stringify(ignores) },
    { name: 'grandchild holding the pipe does not hold the command', passed: stoppedWithinBound(holds), detail: JSON.stringify(holds) },
    {
      name: 'oversized output gives the precise reason',
      passed: typeof oversized === 'string' && oversized.endsWith(`ffmpeg failed on media synthetic: ${OUTPUT_CAP_REASON}`),
      detail: String(oversized),
    },
    {
      name: 'corrupt video keeps the good keyframes',
      passed: Array.isArray(video) && video.includes(EXPECTED_MIME_JPEG),
      detail: JSON.stringify(video),
    },
    {
      name: 'PDF with a corrupt page keeps the rest',
      passed: Array.isArray(pdf) && pdf.filter((mime) => mime === EXPECTED_MIME_PNG).length === PDF_PAGE_COUNT,
      detail: JSON.stringify(pdf),
    },
  ];
}

async function main(): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'akasha-tool-limits-'));
  await generateFixtures(directory);
  await buildImage();
  const checks = checksOf(await runProbe({ directory }));
  checks.forEach(({ name, passed, detail }) => console.log(`${passed ? 'pass' : 'FAIL'}\t${name}\t${detail}`));
  process.exitCode = checks.every(({ passed }) => passed) ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
