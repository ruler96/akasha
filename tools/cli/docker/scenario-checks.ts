import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  Domain,
  ExportRecordKind,
  MEDIA_AUDIO_MAX_BYTES,
  MediaJobStatus,
  MediaType,
  Sensitivity,
  type Clock,
  type Environment,
  type Repeat,
  NOT_JSON_MESSAGE,
} from '@akasha/core';
import { LARGE_MEDIA_BYTES, ScenarioGroup, ToolState } from '../src/scenario-groups';
import type { CheckResult } from '../src/types/scenario-groups.types';
import { PROVIDER_UNREACHABLE_MESSAGE } from '@akasha/client';
import { spawnEndOf, spawnEndTextOf } from '../src/spawn-outcome';
import type { Outcome, Scenario, ScenarioContext } from '../src/types/scenario-checks.types';
import { MEDIA_DIRECTORY, NEVER_ABORTED_SIGNAL } from '../src/constants';
import {
  DEFAULT_LOCALE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  OutputTextKey,
  outputTemplateOf,
  PORTUGUESE_LOCALE,
  outputTextOf,
} from '@akasha/core';

const WORK_ROOT = '/work';
const COMMAND_TIMEOUT_MILLISECONDS = 120_000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const MEDIA_TIMEOUT_MILLISECONDS = 60_000;
const SIGNAL_STATUS = -1;
const MEGABYTE = 1024 * 1024;
const SPARSE_BYTES = 300 * MEGABYTE;
const TEXT_BYTES = 5 * MEGABYTE;
const MP4_HEADER = Buffer.from('\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isom', 'binary');
const HEIC_HEADER = Buffer.from('\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1', 'binary');
const MP3_HEADER = Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00', 'binary');
const STACK_LINE = '\n    at ';
const FAILURE_EVIDENCE_CHARACTERS = 300;

function tailOf({ text }: { text: string }): string {
  return text.slice(-FAILURE_EVIDENCE_CHARACTERS).replace(/\s+/g, ' ');
}
const BOX_SLUG = 'work-personal';
const CLEAN_ENVIRONMENT_KEYS = ['PATH'];
const EXPECTED_VERSION = '0.1.0';

export function requiredVariable({ environment, name }: { environment: Environment; name: string }): string {
  const value = environment.valueOf({ name });
  if (value === null || value.length === 0) throw new Error(`${name} is not set`);
  return value;
}

function cleanEnvironment({ context }: { context: ScenarioContext }): NodeJS.ProcessEnv {
  const entries = CLEAN_ENVIRONMENT_KEYS.flatMap((key) => {
    const value = context.environment.valueOf({ name: key });
    if (value === null) return [];
    return [[key, value]];
  });
  return Object.fromEntries(entries);
}

function baseEnvironment({ context }: { context: ScenarioContext }): NodeJS.ProcessEnv {
  return {
    ...cleanEnvironment({ context }),
    AKASHA_URL: context.serverUrl,
    AKASHA_TOKEN: 'matrix-token',
    NODE_EXTRA_CA_CERTS: requiredVariable({ environment: context.environment, name: 'NODE_EXTRA_CA_CERTS' }),
  };
}

function akasha({
  context,
  args,
  environment = baseEnvironment({ context }),
}: {
  context: ScenarioContext;
  args: string[];
  environment?: NodeJS.ProcessEnv;
}): Outcome {
  const result = context.processSpawner.runSync({
    program: 'akasha',
    args,
    env: environment,
    timeoutMilliseconds: COMMAND_TIMEOUT_MILLISECONDS,
    maxBufferBytes: MAX_OUTPUT_BYTES,
  });
  return {
    status: result.status === null ? SIGNAL_STATUS : result.status,
    end: spawnEndOf({ result }),
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

function filesOf({ directory }: { directory: string }): string[] {
  return existsSync(directory) ? readdirSync(directory) : [];
}

function workDirectory(name: string): string {
  mkdirSync(WORK_ROOT, { recursive: true });
  return mkdtempSync(join(WORK_ROOT, `${name}-`));
}

function referenceOf({ reference, context }: { reference: string; context: ScenarioContext }): string {
  return `${reference}:${context.scenarioName}`;
}

function textItem({ reference, text }: { reference: string; text: string }): Record<string, unknown> {
  return { externalReference: reference, box: BOX_SLUG, title: reference, text };
}

const FIXTURE_LINE_FIELDS = { originalDate: '2020-01-01', sourceType: MediaType.Note, model: 'synthetic-importer' };

function writePlan({ directory, lines }: { directory: string; lines: Record<string, unknown>[] }): string {
  const planPath = join(directory, 'plan.jsonl');
  writeFileSync(planPath, `${lines.map((line) => JSON.stringify({ ...FIXTURE_LINE_FIELDS, ...line })).join('\n')}\n`);
  return planPath;
}

function verdict({ condition, detail, outcome }: { condition: boolean; detail: string; outcome: Outcome }): Omit<CheckResult, 'name'> {
  const hasStack = outcome.stderr.includes(STACK_LINE);
  const isPassing = condition && !hasStack;
  const evidence = isPassing ? '' : ` | stdout: ${tailOf({ text: outcome.stdout })} | stderr: ${tailOf({ text: outcome.stderr })}`;
  return {
    pass: isPassing,
    detail: `${detail}; ${spawnEndTextOf({ end: outcome.end, locale: DEFAULT_LOCALE })}${hasStack ? '; stack trace in stderr' : ''}${evidence}`,
  };
}

function countOf({ text, label }: { text: string; label: string }): number {
  const match = new RegExp(`${label} (\\d+)`).exec(text);
  return match === null ? -1 : Number(match[1]);
}

function writeFixtureFiles({ directory }: { directory: string }): void {
  writeFileSync(join(directory, 'nota fiscal ção 📄.png'), Buffer.from('fake png bytes for a receipt'));
  writeFileSync(join(directory, 'empty.txt'), '');
  writeFileSync(join(directory, 'latin1.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0x6d, 0x6f, 0x6c, 0x68, 0x61, 0x64, 0x6f]));
  writeFileSync(join(directory, 'five.txt'), 'a'.repeat(TEXT_BYTES));
  writeFileSync(join(directory, 'receipt.png'), Buffer.from('fake png bytes for a receipt'));
  symlinkSync(join(directory, 'receipt.png'), join(directory, 'receipt-link.png'));
  writeFileSync(join(directory, 'huge.mp4'), MP4_HEADER);
  truncateSync(join(directory, 'huge.mp4'), SPARSE_BYTES);
  writeFileSync(join(directory, 'clip.mp4'), MP4_HEADER);
  writeFileSync(join(directory, 'scan.pdf'), Buffer.from('%PDF-1.4 not a real pdf'));
  writeFileSync(join(directory, 'photo.tiff'), Buffer.from('II*\0 not a real tiff'));
  writeFileSync(join(directory, 'photo.heic'), HEIC_HEADER);
  writeFileSync(join(directory, 'voice.mp3'), Buffer.concat([MP3_HEADER, Buffer.alloc(MEDIA_AUDIO_MAX_BYTES + 1 - MP3_HEADER.length)]));
}

function fixturePlan({ directory, context }: { directory: string; context: ScenarioContext }): string {
  writeFixtureFiles({ directory });
  return writePlan({
    directory,
    lines: [
      textItem({ reference: referenceOf({ reference: 'plain:one', context }), text: 'Plain text with accents: café, São Paulo, emoji 🎉' }),
      textItem({ reference: referenceOf({ reference: 'plain:two', context }), text: 'Second plain note' }),
      {
        externalReference: referenceOf({ reference: 'file:accents', context }),
        box: BOX_SLUG,
        title: 'accents',
        text: 'receipt with a media file',
        mediaPaths: [{ path: 'nota fiscal ção 📄.png', mime: 'image/png' }],
      },
      {
        externalReference: referenceOf({ reference: 'file:symlink', context }),
        box: BOX_SLUG,
        title: 'symlink',
        text: 'linked',
        mediaPaths: [{ path: 'receipt-link.png', mime: 'image/png' }],
      },
      { externalReference: referenceOf({ reference: 'file:five-mb', context }), box: BOX_SLUG, title: 'five', path: 'five.txt' },
    ],
  });
}

function cliScenarios(): Scenario[] {
  return [
    {
      name: 'help-prints-usage',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['--help'] });
        return verdict({
          condition: outcome.status === 0 && outcome.stdout.includes('usage: akasha export'),
          detail: 'help lists usage',
          outcome,
        });
      },
    },
    {
      name: 'version-prints-version',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['--version'] });
        return verdict({ condition: outcome.status === 0 && outcome.stdout.trim() === EXPECTED_VERSION, detail: 'version', outcome });
      },
    },
    {
      name: 'unknown-command-is-refused',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['frobnicate'] });
        return verdict({
          condition: outcome.status !== 0 && outcome.stderr.includes('usage:'),
          detail: 'unknown command shows usage',
          outcome,
        });
      },
    },
    ...[
      { command: 'import', usage: 'usage: akasha import' },
      { command: 'move', usage: 'usage: akasha move' },
      { command: 'verify', usage: 'usage: akasha verify' },
      { command: 'export', usage: 'usage: akasha export' },
    ].map(({ command, usage }): Scenario => ({
      name: `${command}-usage-error-names-usage`,
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: [command] });
        return verdict({
          condition: outcome.status !== 0 && outcome.stderr.includes(usage),
          detail: `${command} without arguments`,
          outcome,
        });
      },
    })),
    {
      name: 'login-rejects-plain-http-address',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['login', '--url', 'http://akasha.example'] });
        return verdict({ condition: outcome.status !== 0 && outcome.stderr.includes('https'), detail: 'login refuses http', outcome });
      },
    },
    {
      name: 'login-without-keychain-fails-before-browser',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['login', '--url', context.serverUrl] });
        const isClear = outcome.stderr.includes('AKASHA_TOKEN') && !outcome.stderr.includes('ENOENT');
        return verdict({ condition: outcome.status !== 0 && isClear, detail: 'login explains the token fallback', outcome });
      },
    },
    {
      name: 'logout-without-keychain-fails-clearly',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['logout'] });
        return verdict({ condition: !outcome.stderr.includes('ENOENT'), detail: 'logout does not leak a spawn error', outcome });
      },
    },
    {
      name: 'whoami-without-credentials-says-how-to-sign-in',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['whoami'], environment: cleanEnvironment({ context }) });
        return verdict({
          condition: outcome.status !== 0 && outcome.stderr.includes('AKASHA_TOKEN'),
          detail: 'whoami without token points at how to sign in (AKASHA_TOKEN outside macOS)',
          outcome,
        });
      },
    },
    {
      name: 'whoami-with-token-answers',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['whoami'] });
        return verdict({ condition: outcome.status === 0 && outcome.stdout.includes('role: owner'), detail: 'whoami with token', outcome });
      },
    },
    {
      name: 'whoami-with-unwritable-home',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['whoami'], environment: { ...baseEnvironment({ context }), HOME: '/nonexistent/home' } });
        return verdict({ condition: outcome.status === 0, detail: 'whoami with HOME pointing nowhere', outcome });
      },
    },
    {
      name: 'export-writes-manifest-and-records',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = join(workDirectory('export'), 'brain');
        const outcome = akasha({ context, args: ['export', '--out', directory] });
        const files = filesOf({ directory });
        return verdict({
          condition: outcome.status === 0 && files.includes('manifest.json') && files.includes('records.jsonl'),
          detail: `export files ${files.join(',')}`,
          outcome,
        });
      },
    },
    {
      name: 'export-refuses-existing-directory-without-force',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = join(workDirectory('export-twice'), 'brain');
        akasha({ context, args: ['export', '--out', directory] });
        const outcome = akasha({ context, args: ['export', '--out', directory] });
        return verdict({ condition: outcome.status !== 0 && outcome.stderr.includes('--force'), detail: 'second export refused', outcome });
      },
    },
    {
      name: 'export-to-unicode-path-with-spaces',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = join(workDirectory('export-unicode'), 'Exportação 📦 meu drive');
        const outcome = akasha({ context, args: ['export', '--out', directory, '--with-media'] });
        return verdict({
          condition: outcome.status === 0 && filesOf({ directory }).includes('manifest.json'),
          detail: 'unicode export path',
          outcome,
        });
      },
    },
    {
      name: 'import-dry-run-writes-nothing',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('dry');
        const planPath = fixturePlan({ directory, context });
        const outcome = akasha({ context, args: ['import', '--plan', planPath, '--dry-run'] });
        const wroteState = filesOf({ directory }).some((file) => file.endsWith('.state.json'));
        return verdict({
          condition: outcome.status === 0 && outcome.stdout.includes('Dry run:') && !wroteState,
          detail: 'dry run prints a plan and writes no state',
          outcome,
        });
      },
    },
    {
      name: 'import-plan-reports-created-items',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('import');
        const planPath = fixturePlan({ directory, context });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        const created = countOf({ text: outcome.stdout, label: 'created' });
        return verdict({
          condition: created >= 5,
          detail: `created ${created}; failures: ${outcome.stdout
            .split('\n')
            .filter((line) => line.startsWith('failed'))
            .join(' | ')}`,
          outcome,
        });
      },
    },
    {
      name: 'import-rerun-is-idempotent',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('rerun');
        const planPath = fixturePlan({ directory, context });
        akasha({ context, args: ['import', '--plan', planPath] });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition: countOf({ text: outcome.stdout, label: 'created' }) === 0,
          detail: 'second run creates nothing',
          outcome,
        });
      },
    },
    {
      name: 'import-non-utf8-text-is-refused-by-name',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('latin1');
        writeFixtureFiles({ directory });
        const planPath = writePlan({
          directory,
          lines: [
            { externalReference: referenceOf({ reference: 'file:latin1', context }), box: BOX_SLUG, title: 'latin1', path: 'latin1.txt' },
            textItem({ reference: referenceOf({ reference: 'plain:after', context }), text: 'still imported' }),
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition: outcome.status !== 0 && outcome.stderr.includes('latin1.txt is not UTF-8 text') && !outcome.stdout.includes('created'),
          detail: 'latin1 text is refused before any upload',
          outcome,
        });
      },
    },
    {
      name: 'import-accents-spaces-emoji-filenames',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('names');
        writeFixtureFiles({ directory });
        const planPath = writePlan({
          directory,
          lines: [
            {
              externalReference: referenceOf({ reference: 'file:accents', context }),
              box: BOX_SLUG,
              title: 'accents',
              text: 'receipt',
              mediaPaths: [{ path: 'nota fiscal ção 📄.png', mime: 'image/png' }],
            },
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition: outcome.status === 0 && outcome.stdout.includes('created 1'),
          detail: 'unicode media filename',
          outcome,
        });
      },
    },
    {
      name: 'import-symlinked-media-is-followed',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('symlink');
        writeFixtureFiles({ directory });
        const targetPath = join(directory, 'unique-receipt.png');
        writeFileSync(targetPath, Buffer.from(directory));
        symlinkSync(targetPath, join(directory, 'unique-receipt-link.png'));
        const planPath = writePlan({
          directory,
          lines: [
            {
              externalReference: referenceOf({ reference: 'file:symlink', context }),
              box: BOX_SLUG,
              title: 'symlink',
              text: `linked ${directory}`,
              mediaPaths: [{ path: 'unique-receipt-link.png', mime: 'image/png' }],
            },
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({ condition: outcome.status === 0 && outcome.stdout.includes('created 1'), detail: 'symlink media', outcome });
      },
    },
    {
      name: 'import-empty-text-is-refused-by-name',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('empty');
        writeFixtureFiles({ directory });
        const planPath = writePlan({
          directory,
          lines: [
            { externalReference: referenceOf({ reference: 'file:empty', context }), box: BOX_SLUG, title: 'empty', path: 'empty.txt' },
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition: outcome.status !== 0 && outcome.stderr.includes('empty.txt is empty'),
          detail: 'empty text is refused',
          outcome,
        });
      },
    },
    {
      name: 'import-five-mb-text-is-attached-not-failed',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('five');
        writeFixtureFiles({ directory });
        writeFileSync(join(directory, 'five-unique.txt'), `${directory}${'a'.repeat(TEXT_BYTES)}`);
        const planPath = writePlan({
          directory,
          lines: [
            {
              externalReference: referenceOf({ reference: 'file:five-mb', context }),
              box: BOX_SLUG,
              title: 'five',
              path: 'five-unique.txt',
            },
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({ condition: outcome.status === 0 && outcome.stdout.includes('created 1'), detail: '5 MB text imports', outcome });
      },
    },
    {
      name: 'import-missing-media-is-refused-before-upload',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('missing');
        writeFixtureFiles({ directory });
        const planPath = writePlan({
          directory,
          lines: [
            textItem({
              reference: referenceOf({ reference: 'plain:before-missing', context }),
              text: 'imported only if the plan is valid',
            }),
            {
              externalReference: referenceOf({ reference: 'file:missing-media', context }),
              box: BOX_SLUG,
              title: 'missing',
              text: 'no file',
              mediaPaths: [{ path: 'absent.png', mime: 'image/png' }],
            },
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition:
            outcome.status !== 0 &&
            outcome.stderr.includes('Plan line 2') &&
            outcome.stderr.includes('absent.png') &&
            !outcome.stdout.includes('created'),
          detail: 'missing media stops the plan before any upload',
          outcome,
        });
      },
    },
    {
      name: 'extraction-prints-counts',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['extraction'] });
        return verdict({ condition: outcome.status === 0 && outcome.stdout.includes('done'), detail: 'extraction status', outcome });
      },
    },
    {
      name: 'move-by-reference-moves-source',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['move', '--to', 'vault', '--reference', 'notion:roadmap'] });
        return verdict({ condition: outcome.status === 0 && outcome.stdout.includes('moved'), detail: 'move succeeds', outcome });
      },
    },
    {
      name: 'move-missing-reference-exits-nonzero',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['move', '--to', 'vault', '--reference', 'missing'] });
        return verdict({ condition: outcome.status !== 0, detail: 'move of a missing source fails', outcome });
      },
    },
    {
      name: 'verify-dry-run-estimates',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['verify', '--box', BOX_SLUG, '--dry-run'] });
        return verdict({ condition: outcome.status === 0 && outcome.stdout.length > 0, detail: 'verify dry run', outcome });
      },
    },
    {
      name: 'restore-dry-run-reads-contract-records',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const directory = workDirectory('restore');
        const records = [
          {
            record: ExportRecordKind.Box,
            id: 1,
            slug: BOX_SLUG,
            name: 'Work',
            description: null,
            domain: Domain.Work,
            sensitivity: Sensitivity.Personal,
            restricted: 0,
            createdAt: '2026-01-01T00:00:00.000Z',
            archivedAt: null,
          },
          {
            record: ExportRecordKind.Source,
            id: 'source-restore-0001',
            mediaType: MediaType.Note,
            contentHash: 'c'.repeat(64),
            storageKey: 'sources/source-restore-0001',
            ingestedAt: '2026-12-01T10:00:00.000Z',
            domain: Domain.Work,
            sensitivity: Sensitivity.Personal,
            boxId: 1,
            injectionSuspected: 0,
            title: 'Restore check',
            occurredAt: null,
            url: null,
            intakeModel: 'matrix',
            divergences: '',
            originalDate: null,
            externalReference: null,
            supersededBy: null,
            text: null,
            queueStatus: null,
            queuedAt: null,
          },
        ];
        writeFileSync(join(directory, 'records.jsonl'), `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
        const outcome = akasha({ context, args: ['import', '--from-export', directory, '--dry-run'] });
        return verdict({
          condition: outcome.status === 0 && outcome.stdout.includes('Dry run: 2 records'),
          detail: 'restore dry run reads records in the server contract',
          outcome,
        });
      },
    },
    {
      name: 'setup-without-claude-prints-the-commands',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({ context, args: ['setup'] });
        return verdict({
          condition: outcome.status === 0 && outcome.stdout.includes('Claude Code was not found') && !outcome.stderr.includes('ENOENT'),
          detail: 'setup without claude explains how to install the plugin',
          outcome,
        });
      },
    },
    {
      name: 'unreachable-server-fails-without-stack',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({
          context,
          args: ['whoami'],
          environment: { ...baseEnvironment({ context }), AKASHA_URL: 'https://nowhere.invalid:8443' },
        });
        return verdict({ condition: outcome.status !== 0, detail: 'unreachable server', outcome });
      },
    },
    {
      name: 'plain-http-server-is-refused',
      group: ScenarioGroup.Cli,
      run: async (context) => {
        const outcome = akasha({
          context,
          args: ['whoami'],
          environment: { ...baseEnvironment({ context }), AKASHA_URL: 'http://akasha.example' },
        });
        return verdict({ condition: outcome.status !== 0 && outcome.stderr.includes('https'), detail: 'http refused', outcome });
      },
    },
  ];
}

const MULTIPART_BYTES = 120 * MEGABYTE;
const PART_ONE_MARKER = '"partNumber": 1';
const FIRST_COMPLETED_PATTERN = /"completed": \[\s+"/;
const STATE_FILE_SUFFIX = '.state.json';
const INTERRUPT_POLL_MILLISECONDS = 50;
const BATCH_ITEM_COUNT = 120;
const MINIMAL_PDF_CONTENT = '0 0 1 rg 10 10 180 180 re f';

function mediaPlanOf({
  context,
  directory,
  path,
  mime,
  reference,
}: {
  context: ScenarioContext;
  directory: string;
  path: string;
  mime: string;
  reference: string;
}): string {
  return writePlan({
    directory,
    lines: [
      {
        externalReference: referenceOf({ reference, context }),
        box: BOX_SLUG,
        title: reference,
        text: `media ${reference}`,
        mediaPaths: [{ path, mime }],
      },
    ],
  });
}

function corruptMediaScenario(): Scenario {
  return {
    name: 'corrupt-media-is-reported-and-its-text-still-indexes',
    group: ScenarioGroup.MediaAbsent,
    run: async (context) => {
      const directory = workDirectory('corrupt');
      writeFixtureFiles({ directory });
      writeFileSync(join(directory, 'corrupt.mp4'), Buffer.from('not really a video'));
      const planPath = mediaPlanOf({ context, directory, path: 'corrupt.mp4', mime: 'video/mp4', reference: 'corrupt' });
      const outcome = akasha({ context, args: ['import', '--plan', planPath] });
      return verdict({
        condition: outcome.status === 0 && outcome.stdout.includes('the bytes are not video/mp4'),
        detail: 'corrupt media whose text indexes exits zero and prints the rendition failure with its reason',
        outcome,
      });
    },
  };
}

function hintScenario({ name, path, mime, hint }: { name: string; path: string; mime: string; hint: string }): Scenario {
  return {
    name,
    group: ScenarioGroup.MediaAbsent,
    run: async (context) => {
      const directory = workDirectory(name);
      writeFixtureFiles({ directory });
      const planPath = mediaPlanOf({ context, directory, path, mime, reference: name });
      const startedAt = context.clock.now();
      const outcome = akasha({ context, args: ['import', '--plan', planPath] });
      const elapsedMilliseconds = context.clock.now() - startedAt;
      return verdict({
        condition:
          context.toolState === ToolState.Absent &&
          outcome.status !== 0 &&
          `${outcome.stdout}${outcome.stderr}`.includes(hint) &&
          !outcome.stdout.includes('created 1') &&
          elapsedMilliseconds < MEDIA_TIMEOUT_MILLISECONDS,
        detail: `stops with the install hint in ${elapsedMilliseconds} ms`,
        outcome,
      });
    },
  };
}

function mediaAbsentScenarios(): Scenario[] {
  return [
    corruptMediaScenario(),
    hintScenario({ name: 'video-stops-with-ffprobe-hint', path: 'clip.mp4', mime: 'video/mp4', hint: 'ffprobe is not installed' }),
    hintScenario({
      name: 'sparse-300mb-video-stops-before-reading-it',
      path: 'huge.mp4',
      mime: 'video/mp4',
      hint: 'ffprobe is not installed',
    }),
    hintScenario({
      name: 'audio-over-25mb-stops-with-ffprobe-hint',
      path: 'voice.mp3',
      mime: 'audio/mpeg',
      hint: 'ffprobe is not installed',
    }),
    hintScenario({
      name: 'scanned-pdf-stops-with-pdfinfo-hint',
      path: 'scan.pdf',
      mime: 'application/pdf',
      hint: 'pdfinfo is not installed',
    }),
    hintScenario({ name: 'tiff-stops-with-magick-hint', path: 'photo.tiff', mime: 'image/tiff', hint: 'magick is not installed' }),
    hintScenario({ name: 'heic-stops-with-magick-hint', path: 'photo.heic', mime: 'image/heic', hint: 'magick is not installed' }),
  ];
}

function minimalPdf(): Buffer {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << >> >>',
    `<< /Length ${MINIMAL_PDF_CONTENT.length} >>\nstream\n${MINIMAL_PDF_CONTENT}\nendstream`,
  ];
  const header = '%PDF-1.4\n';
  const bodies = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`);
  const offsets = bodies.reduce<number[]>(
    (previous, _body, index) => [...previous, header.length + bodies.slice(0, index).join('').length],
    [],
  );
  const xrefOffset = header.length + bodies.join('').length;
  const table = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}`;
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(`${header}${bodies.join('')}${xref}${trailer}`, 'latin1');
}

function mediaFixtures({ context, directory }: { context: ScenarioContext; directory: string }): void {
  context.fixtureEncoder.encode({
    args: [
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=3:size=320x240:rate=5',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=3',
      '-shortest',
      '-pix_fmt',
      'yuv420p',
      join(directory, 'talk.mp4'),
    ],
  });
  context.fixtureEncoder.encode({
    args: ['-f', 'lavfi', '-i', 'testsrc=duration=2:size=160x120:rate=5', '-pix_fmt', 'yuv420p', join(directory, 'silent.mp4')],
  });
  context.fixtureEncoder.encode({ args: ['-f', 'lavfi', '-i', 'testsrc=size=64x64', '-frames:v', '1', join(directory, 'photo.tiff')] });
  writeFileSync(join(directory, 'scanned.pdf'), minimalPdf());
  writeFileSync(join(directory, 'broken.mp4'), Buffer.from('not a video'));
  writeFileSync(join(directory, 'broken.heic'), Buffer.from('not a real heic'));
}

function presentScenario({
  name,
  path,
  mime,
  condition,
  detail,
}: {
  name: string;
  path: string;
  mime: string;
  condition: (outcome: Outcome) => boolean;
  detail: string;
}): Scenario {
  return {
    name,
    group: ScenarioGroup.MediaPresent,
    run: async (context) => {
      const directory = workDirectory(name);
      mediaFixtures({ context, directory });
      const planPath = mediaPlanOf({ context, directory, path, mime, reference: name });
      const outcome = akasha({ context, args: ['import', '--plan', planPath] });
      return verdict({ condition: context.toolState === ToolState.Present && condition(outcome), detail, outcome });
    },
  };
}

function rerunScenario(): Scenario {
  return {
    name: 'rerun-of-a-rendered-video-backfills-nothing',
    group: ScenarioGroup.MediaPresent,
    run: async (context) => {
      const directory = workDirectory('rerun-video');
      mediaFixtures({ context, directory });
      const planPath = mediaPlanOf({ context, directory, path: 'talk.mp4', mime: 'video/mp4', reference: 'rerun-video' });
      akasha({ context, args: ['import', '--plan', planPath] });
      const outcome = akasha({ context, args: ['import', '--plan', planPath] });
      return verdict({
        condition:
          context.toolState === ToolState.Present &&
          outcome.status === 0 &&
          outcome.stdout.includes('created 0') &&
          outcome.stdout.includes('attach failures 0'),
        detail: 'second run creates nothing and attaches nothing new',
        outcome,
      });
    },
  };
}

function mediaPresentScenarios(): Scenario[] {
  return [
    rerunScenario(),
    presentScenario({
      name: 'video-with-speech-produces-renditions',
      path: 'talk.mp4',
      mime: 'video/mp4',
      detail: 'speech and keyframes are attached',
      condition: (outcome) =>
        outcome.status === 0 && outcome.stdout.includes('attached 1 of 1 items') && outcome.stdout.includes('attach failures 0'),
    }),
    presentScenario({
      name: 'silent-video-produces-keyframes-only',
      path: 'silent.mp4',
      mime: 'video/mp4',
      detail: 'a video without sound still gets keyframes',
      condition: (outcome) => outcome.status === 0 && outcome.stdout.includes('attached 1 of 1 items'),
    }),
    presentScenario({
      name: 'scanned-pdf-renders-page-images',
      path: 'scanned.pdf',
      mime: 'application/pdf',
      detail: 'a PDF without a text layer is rendered to pages',
      condition: (outcome) => outcome.status === 0 && outcome.stdout.includes('attached 1 of 1 items'),
    }),
    presentScenario({
      name: 'tiff-converts-to-jpeg',
      path: 'photo.tiff',
      mime: 'image/tiff',
      detail: 'tiff is converted and attached',
      condition: (outcome) => outcome.status === 0 && outcome.stdout.includes('attached 1 of 1 items'),
    }),
    presentScenario({
      name: 'heic-that-ffmpeg-cannot-read-fails-only-its-rendition',
      path: 'broken.heic',
      mime: 'image/heic',
      detail: 'an unreadable heic reports its rendition failure by hash',
      condition: (outcome) => outcome.status === 0 && outcome.stdout.includes('rendition failed for media'),
    }),
    presentScenario({
      name: 'corrupt-video-fails-only-its-rendition',
      path: 'broken.mp4',
      mime: 'video/mp4',
      detail: 'a corrupt video reports its rendition failure by hash',
      condition: (outcome) => outcome.status === 0 && outcome.stdout.includes('rendition failed for media'),
    }),
  ];
}

function text120Plan({ directory, prefix, context }: { directory: string; prefix: string; context: ScenarioContext }): string {
  return writePlan({
    directory,
    lines: Array.from({ length: BATCH_ITEM_COUNT }, (_, index) =>
      textItem({ reference: referenceOf({ reference: `${prefix}:${index}`, context }), text: `note ${index} of ${prefix}` }),
    ),
  });
}

function runInterrupted({
  context,
  args,
  environment,
  isReached,
}: {
  context: ScenarioContext;
  args: string[];
  environment: NodeJS.ProcessEnv;
  isReached: (output: string) => boolean;
}): Promise<{ signal: NodeJS.Signals | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = context.processSpawner.start({ program: 'akasha', args, env: environment });
    let collected = '';
    const watch = context.repeat({
      milliseconds: INTERRUPT_POLL_MILLISECONDS,
      run: () => {
        if (isReached(collected)) child.kill('SIGKILL');
      },
    });
    child.stdout.on('data', (chunk: Buffer) => {
      collected += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      collected += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (_status, signal) => {
      watch.cancel();
      resolve({ signal, output: collected });
    });
  });
}

const WATCH_CYCLE_DONE = 'watch cycle done';
const WHITE_PIXEL_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC';
const BLACK_PIXEL_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC';
const WATCH_CYCLE_TIMEOUT_MILLISECONDS = 60_000;

function watchKilledScenario(): Scenario {
  return {
    name: 'watch-killed-resumes-without-duplicates',
    group: ScenarioGroup.Interrupted,
    run: async (context) => {
      const home = workDirectory('watch-home');
      const folder = workDirectory('watch-folder');
      const environment = { ...baseEnvironment({ context }), HOME: home };
      writeFileSync(join(folder, 'receipt.png'), Buffer.from(WHITE_PIXEL_PNG_BASE64, 'base64'));
      writeFileSync(join(folder, 'notes.txt'), 'first note');
      const added = akasha({ context, args: ['watch', 'add', folder, '--box', BOX_SLUG], environment });
      const first = await runInterrupted({
        context,
        args: ['watch', 'run'],
        environment,
        isReached: (output) => output.includes(WATCH_CYCLE_DONE),
      });
      writeFileSync(join(folder, 'receipt.png'), Buffer.from(BLACK_PIXEL_PNG_BASE64, 'base64'));
      writeFileSync(join(folder, 'font.ttf'), Buffer.from('not a font'));
      rmSync(join(folder, 'notes.txt'));
      const second = await runInterrupted({
        context,
        args: ['watch', 'run'],
        environment,
        isReached: (output) => output.includes(WATCH_CYCLE_DONE),
      });
      const status = akasha({ context, args: ['watch', 'status'], environment });
      return verdict({
        condition:
          added.status === 0 &&
          first.signal === 'SIGKILL' &&
          first.output.includes('created 2') &&
          second.signal === 'SIGKILL' &&
          second.output.includes('created 1') &&
          status.stdout.includes(`${folder} -> box ${BOX_SLUG}: 2 files seen`),
        detail:
          'watch killed twice: the first cycle imports two files, the second imports only the changed and new ones, and the removed note is not re-imported',
        outcome: status,
      });
    },
  };
}

function interruptedScenarios(): Scenario[] {
  return [
    watchKilledScenario(),
    {
      name: 'interrupted-import-resumes-without-duplicates',
      group: ScenarioGroup.Interrupted,
      run: async (context) => {
        const directory = workDirectory('interrupt');
        const planPath = text120Plan({ context, directory, prefix: 'interrupt' });
        const statePath = `${planPath}${STATE_FILE_SUFFIX}`;
        const { signal } = await runInterrupted({
          context,
          args: ['import', '--plan', planPath],
          environment: baseEnvironment({ context }),
          isReached: () => existsSync(statePath) && FIRST_COMPLETED_PATTERN.test(readFileSync(statePath, 'utf8')),
        });
        const resumed = akasha({ context, args: ['import', '--plan', planPath] });
        const again = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition:
            signal === 'SIGKILL' && resumed.status === 0 && resumed.stdout.includes('failed 0') && again.stdout.includes('created 0'),
          detail: `killed after the first batch was checkpointed (${signal}), resume completes, then a rerun creates nothing`,
          outcome: resumed,
        });
      },
    },
  ];
}

const ALTERED_MEDIA_REASON = 'arrived altered';
const SCRATCH_ROOT = '/scratch';

function downloadScenarios(): Scenario[] {
  return [
    {
      name: 'large-media-download-streams-under-memory-limit',
      group: ScenarioGroup.Download,
      run: async (context) => {
        const scratch = mkdtempSync(join(SCRATCH_ROOT, 'download-'));
        const directory = join(scratch, 'brain');
        const outcome = akasha({ context, args: ['export', '--out', directory, '--with-media'] });
        const mediaDirectory = join(directory, MEDIA_DIRECTORY);
        const mediaFiles = existsSync(mediaDirectory) ? readdirSync(mediaDirectory) : [];
        const mediaSizes = mediaFiles.map((name) => statSync(join(mediaDirectory, name)).size);
        rmSync(scratch, { recursive: true, force: true });
        return verdict({
          condition: outcome.status === 0 && mediaSizes.length === 1 && mediaSizes[0] === LARGE_MEDIA_BYTES,
          detail: `a ${LARGE_MEDIA_BYTES} byte download is written under the client memory limit`,
          outcome,
        });
      },
    },
  ];
}

function corruptDownloadScenarios(): Scenario[] {
  return [
    {
      name: 'corrupt-download-is-refused-and-leaves-no-partial',
      group: ScenarioGroup.CorruptDownload,
      run: async (context) => {
        const scratch = mkdtempSync(join(SCRATCH_ROOT, 'corrupt-download-'));
        const directory = join(scratch, 'brain');
        const outcome = akasha({ context, args: ['export', '--out', directory, '--with-media'] });
        const mediaDirectory = join(directory, MEDIA_DIRECTORY);
        const mediaFiles = existsSync(mediaDirectory) ? readdirSync(mediaDirectory) : [];
        rmSync(scratch, { recursive: true, force: true });
        return verdict({
          condition: outcome.status !== 0 && outcome.stderr.includes(ALTERED_MEDIA_REASON) && mediaFiles.length === 0,
          detail: 'a download that does not match its hash is refused and leaves no file behind',
          outcome,
        });
      },
    },
  ];
}

function faultScenarios(): Scenario[] {
  return [
    {
      name: 'rate-limited-calls-are-retried',
      group: ScenarioGroup.Faults,
      run: async (context) => {
        const directory = workDirectory('rate-limit');
        const planPath = text120Plan({ context, directory, prefix: 'rate' });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition: outcome.status === 0 && outcome.stdout.includes(`created ${BATCH_ITEM_COUNT}`),
          detail: 'import survives 429s',
          outcome,
        });
      },
    },
    {
      name: 'large-media-part-failure-is-retried',
      group: ScenarioGroup.Faults,
      run: async (context) => {
        const directory = workDirectory('multipart');
        writeFileSync(join(directory, 'big.bin'), Buffer.alloc(MULTIPART_BYTES));
        const planPath = writePlan({
          directory,
          lines: [
            {
              externalReference: referenceOf({ reference: 'file:multipart', context }),
              box: BOX_SLUG,
              title: 'multipart',
              text: 'big',
              mediaPaths: [{ path: 'big.bin', mime: 'application/octet-stream' }],
            },
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition: outcome.status === 0 && outcome.stdout.includes('created 1'),
          detail: 'a 5xx on one part does not fail the import',
          outcome,
        });
      },
    },
    {
      name: 'killed-mid-media-upload-resumes-from-the-checkpoint',
      group: ScenarioGroup.Faults,
      run: async (context) => {
        const directory = workDirectory('mid-upload');
        writeFileSync(join(directory, 'big.bin'), Buffer.alloc(MULTIPART_BYTES));
        const planPath = writePlan({
          directory,
          lines: [
            {
              externalReference: referenceOf({ reference: 'file:mid-upload', context }),
              box: BOX_SLUG,
              title: 'mid-upload',
              text: 'big',
              mediaPaths: [{ path: 'big.bin', mime: 'application/octet-stream' }],
            },
          ],
        });
        const statePath = `${planPath}${STATE_FILE_SUFFIX}`;
        const { signal } = await runInterrupted({
          context,
          args: ['import', '--plan', planPath],
          environment: baseEnvironment({ context }),
          isReached: () => existsSync(statePath) && readFileSync(statePath, 'utf8').includes(PART_ONE_MARKER),
        });
        const resumed = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition: signal === 'SIGKILL' && resumed.status === 0 && resumed.stdout.includes('failed 0'),
          detail: `killed after part 1 was checkpointed (${signal}), resume completes`,
          outcome: resumed,
        });
      },
    },
  ];
}

function expiredScenarios(): Scenario[] {
  return [
    {
      name: 'expired-session-stops-with-login-hint',
      group: ScenarioGroup.Expired,
      run: async (context) => {
        const directory = workDirectory('expired');
        const planPath = text120Plan({ context, directory, prefix: 'expired' });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition: outcome.status !== 0 && outcome.stderr.includes('run akasha login'),
          detail: 'expired token names the fix',
          outcome,
        });
      },
    },
  ];
}

function nonJsonScenarios(): Scenario[] {
  return [
    {
      name: 'non-json-body-names-the-problem',
      group: ScenarioGroup.NonJson,
      run: async (context) => {
        const directory = workDirectory('non-json');
        const planPath = text120Plan({ context, directory, prefix: 'non-json' });
        const outcome = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition: outcome.status !== 0 && outcome.stderr.includes(NOT_JSON_MESSAGE),
          detail: 'a non-JSON answer is reported in plain words',
          outcome,
        });
      },
    },
  ];
}

function droppedScenarios(): Scenario[] {
  return [
    {
      name: 'server-drops-mid-import-then-resumes',
      group: ScenarioGroup.Dropped,
      run: async (context) => {
        const directory = workDirectory('dropped');
        const planPath = text120Plan({ context, directory, prefix: 'dropped' });
        const interrupted = akasha({ context, args: ['import', '--plan', planPath] });
        const resumed = akasha({ context, args: ['import', '--plan', planPath] });
        return verdict({
          condition:
            interrupted.status !== 0 &&
            interrupted.stderr.includes(PROVIDER_UNREACHABLE_MESSAGE) &&
            resumed.status === 0 &&
            resumed.stdout.includes(`created ${BATCH_ITEM_COUNT}`),
          detail: 'dropped import names the server and the same command finishes it',
          outcome: resumed,
        });
      },
    },
  ];
}

const REAL_ORIGINAL_DATE = '2020-01-01';
const REAL_MODEL = 'synthetic-importer';
const REAL_MOVE_TARGET_BOX = 'home-personal';
const REAL_LONG_TEXT_BYTES = 300 * 1024;
const REAL_EXTRACTION_JOB_LINE = new RegExp(`^(${Object.values(MediaJobStatus).join('|')}) `);
const REAL_TIFF_BASE64 =
  'SUkqABAAAAD//////////w8AAAEDAAEAAAACAAAAAQEDAAEAAAACAAAAAgEDAAEAAAAQAAAAAwEDAAEAAAABAAAABgEDAAEAAAABAAAACgEDAAEAAAABAAAAEQEEAAEAAAAIAAAAEgEDAAEAAAABAAAAFQEDAAEAAAABAAAAFgEDAAEAAAACAAAAFwEEAAEAAAAIAAAAHAEDAAEAAAABAAAAKQEDAAIAAAAAAAEAPgEFAAIAAAD6AAAAPwEFAAYAAADKAAAAAAAAAIXrUQAAAIAAw/WoAAAAAALNzEwAAAAAAc3MTAAAAIAAzcxMAAAAAAKPwvUAAAAAEDcaoAAAAAACK4cKAAAAIAA=';
const REAL_TIFF_MIME = 'image/tiff';
const REAL_RENDER_ATTEMPTS = 60;
const REAL_RENDER_POLL_MILLISECONDS = 2_000;
const REAL_RENDERED_COUNT_PATTERN = new RegExp(`\\b${MediaJobStatus.Rendered} (\\d+)`, 'g');
const REAL_RENDERED_JOBS_ADDED = 1;
const REAL_TOKEN_REJECTED = outputTemplateOf({
  key: OutputTextKey.TokenRejected,
  locale: PORTUGUESE_LOCALE,
  values: { status: HTTP_UNAUTHORIZED_STATUS_CODE },
}).text;
const REAL_LOCALE = PORTUGUESE_LOCALE;
const PLACEHOLDER_SEPARATOR = /\{(\w+)\}/;
const REGEX_SPECIAL_CHARACTERS = /[.*+?^${}()|[\]\\]/g;

function realEnvironment({ token, context }: { token: string; context: ScenarioContext }): NodeJS.ProcessEnv {
  return { ...cleanEnvironment({ context }), AKASHA_URL: context.serverUrl, AKASHA_TOKEN: token };
}

function realLine({ reference, body }: { reference: string; body: Record<string, unknown> }): Record<string, unknown> {
  return {
    externalReference: reference,
    originalDate: REAL_ORIGINAL_DATE,
    box: BOX_SLUG,
    sourceType: MediaType.Note,
    title: reference,
    model: REAL_MODEL,
    ...body,
  };
}

function extractionJobLinesOf({ stdout }: { stdout: string }): string[] {
  return stdout.split('\n').filter((line) => REAL_EXTRACTION_JOB_LINE.test(line));
}

function isReasonPrinted({ line }: { line: string }): boolean {
  return !line.endsWith(`: ${outputTextOf({ key: OutputTextKey.NoReasonGiven, locale: REAL_LOCALE }).text}`);
}

function escapedTextOf({ text }: { text: string }): string {
  return text.replace(REGEX_SPECIAL_CHARACTERS, '\\$&');
}

function printedPatternOf({ key, values = {} }: { key: OutputTextKey; values?: Partial<Record<string, string | number>> }): RegExp {
  const source = outputTextOf({ key, locale: REAL_LOCALE })
    .text.split(PLACEHOLDER_SEPARATOR)
    .map((part, index) => {
      if (index % 2 === 0) return escapedTextOf({ text: part });
      const value = values[part];
      return value === undefined ? '.*?' : escapedTextOf({ text: String(value) });
    })
    .join('');
  return new RegExp(source);
}

function renderedCountOf({ stdout }: { stdout: string }): number {
  return [...stdout.matchAll(REAL_RENDERED_COUNT_PATTERN)].map((match) => Number(match[1])).reduce((total, count) => total + count, 0);
}

async function renderedTiffOf({
  context,
  environment,
  renderedBefore,
  attemptsLeft,
}: {
  context: ScenarioContext;
  environment: NodeJS.ProcessEnv;
  renderedBefore: number;
  attemptsLeft: number;
}): Promise<{ rendered: boolean; lastSeen: string }> {
  const outcome = akasha({ context, args: ['extraction'], environment });
  const lastSeen = tailOf({ text: outcome.stdout });
  if (renderedCountOf({ stdout: outcome.stdout }) === renderedBefore + REAL_RENDERED_JOBS_ADDED) return { rendered: true, lastSeen };
  if (attemptsLeft === 0) return { rendered: false, lastSeen };
  await context.pause({ milliseconds: REAL_RENDER_POLL_MILLISECONDS, signal: NEVER_ABORTED_SIGNAL });
  return renderedTiffOf({ context, environment, renderedBefore, attemptsLeft: attemptsLeft - 1 });
}

function realScenarios(): Scenario[] {
  const group = ScenarioGroup.Real;
  const owner = ({ context }: { context: ScenarioContext }): NodeJS.ProcessEnv =>
    realEnvironment({ token: requiredVariable({ environment: context.environment, name: 'AKASHA_MATRIX_OWNER_TOKEN' }), context });
  const restore = ({ context }: { context: ScenarioContext }): NodeJS.ProcessEnv =>
    realEnvironment({ token: requiredVariable({ environment: context.environment, name: 'AKASHA_MATRIX_RESTORE_TOKEN' }), context });
  const realWork = workDirectory('real');
  const exportDirectory = join(realWork, 'export');
  const textPlan = (directory: string): string =>
    writePlan({
      directory,
      lines: [
        realLine({ reference: 'diary:one', body: { title: 'one', text: 'Texto simples com acentos: café, São Paulo 🎉' } }),
        realLine({ reference: 'diary:two', body: { title: 'two', text: 'Segunda nota' } }),
        realLine({ reference: 'diary:three', body: { title: 'three', text: 'Terceira nota' } }),
      ],
    });
  const textPlanPath = textPlan(workDirectory('real-text'));
  return [
    {
      name: 'real-whoami-answers-as-owner',
      group,
      run: async (context) => {
        const outcome = akasha({ context, args: ['whoami'], environment: owner({ context }) });
        return verdict({
          condition:
            outcome.status === 0 && printedPatternOf({ key: OutputTextKey.WhoamiRole, values: { role: 'owner' } }).test(outcome.stdout),
          detail: 'whoami reports owner',
          outcome,
        });
      },
    },
    {
      name: 'real-rejected-token-fails-without-stack',
      group,
      run: async (context) => {
        const outcome = akasha({ context, args: ['whoami'], environment: realEnvironment({ token: 'not-a-real-token', context }) });
        return verdict({
          condition: outcome.status !== 0 && outcome.stderr.includes(REAL_TOKEN_REJECTED),
          detail: 'a made-up token is refused with the sign-in hint',
          outcome,
        });
      },
    },
    {
      name: 'real-text-import-creates-items',
      group,
      run: async (context) => {
        const outcome = akasha({ context, args: ['import', '--plan', textPlanPath], environment: owner({ context }) });
        return verdict({
          condition:
            outcome.status === 0 &&
            printedPatternOf({ key: OutputTextKey.ImportCounts, values: { created: 3, failed: 0 } }).test(outcome.stdout),
          detail: 'three text items created',
          outcome,
        });
      },
    },
    {
      name: 'real-rerun-skips-every-item',
      group,
      run: async (context) => {
        const outcome = akasha({ context, args: ['import', '--plan', textPlanPath], environment: owner({ context }) });
        return verdict({
          condition:
            outcome.status === 0 &&
            printedPatternOf({ key: OutputTextKey.ImportSummary, values: { alreadyDone: 3 } }).test(outcome.stdout) &&
            printedPatternOf({ key: OutputTextKey.ImportCounts, values: { created: 0 } }).test(outcome.stdout),
          detail: 'second run creates nothing',
          outcome,
        });
      },
    },
    {
      name: 'real-oversized-text-becomes-attachment',
      group,
      run: async (context) => {
        const directory = workDirectory('real-long');
        writeFileSync(join(directory, 'long.txt'), 'a'.repeat(REAL_LONG_TEXT_BYTES));
        const planPath = writePlan({
          directory,
          lines: [realLine({ reference: 'diary:long', body: { path: 'long.txt' } })],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath], environment: owner({ context }) });
        return verdict({
          condition:
            outcome.status === 0 &&
            printedPatternOf({ key: OutputTextKey.ImportCounts, values: { created: 1, failed: 0 } }).test(outcome.stdout),
          detail: 'a 300 KiB text is stored as a text attachment',
          outcome,
        });
      },
    },
    {
      name: 'real-non-utf8-file-stops-plan-with-message',
      group,
      run: async (context) => {
        const directory = workDirectory('real-latin1');
        writeFileSync(join(directory, 'latin1.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
        const planPath = writePlan({ directory, lines: [realLine({ reference: 'latin:one', body: { path: 'latin1.txt' } })] });
        const outcome = akasha({ context, args: ['import', '--plan', planPath], environment: owner({ context }) });
        return verdict({
          condition: outcome.status !== 0 && printedPatternOf({ key: OutputTextKey.FileNotUtf8 }).test(outcome.stderr),
          detail: 'a Latin-1 file is refused with the save-as-UTF-8 message',
          outcome,
        });
      },
    },
    {
      name: 'real-png-attaches-without-tools',
      group,
      run: async (context) => {
        const directory = workDirectory('real-png');
        writeFileSync(join(directory, 'nota fiscal ção 📄.png'), Buffer.from('fake png bytes for a receipt'));
        const planPath = writePlan({
          directory,
          lines: [
            realLine({
              reference: 'receipt:png',
              body: { text: 'receipt', mediaPaths: [{ path: 'nota fiscal ção 📄.png', mime: 'image/png' }] },
            }),
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath], environment: owner({ context }) });
        return verdict({
          condition:
            outcome.status === 0 &&
            printedPatternOf({ key: OutputTextKey.ImportAttachments, values: { attached: 1, attachable: 1 } }).test(outcome.stdout),
          detail: 'a PNG needs no conversion, so it attaches on a bare image',
          outcome,
        });
      },
    },
    {
      name: 'real-tiff-attaches-with-tools-and-stops-without',
      group,
      run: async (context) => {
        const directory = workDirectory('real-tiff');
        if (context.toolState === ToolState.Present) mediaFixtures({ context, directory });
        if (context.toolState === ToolState.Absent) writeFileSync(join(directory, 'photo.tiff'), Buffer.from('II*\0 not a real tiff'));
        const planPath = writePlan({
          directory,
          lines: [
            realLine({
              reference: 'photo:tiff',
              body: { text: 'photo', mediaPaths: [{ path: 'photo.tiff', mime: 'image/tiff' }] },
            }),
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', planPath], environment: owner({ context }) });
        const isPassing =
          outcome.status === 0 &&
          printedPatternOf({ key: OutputTextKey.ImportAttachments, values: { attached: 1, attachable: 1 } }).test(outcome.stdout);
        return verdict({ condition: isPassing, detail: `TIFF with tools state ${context.toolState}`, outcome });
      },
    },
    {
      name: 'real-tiff-job-reaches-rendered',
      group,
      run: async (context) => {
        const directory = workDirectory('real-tiff-render');
        writeFileSync(join(directory, 'photo.tiff'), Buffer.from(REAL_TIFF_BASE64, 'base64'));
        const planPath = writePlan({
          directory,
          lines: [
            realLine({ reference: 'photo:render', body: { text: 'render', mediaPaths: [{ path: 'photo.tiff', mime: REAL_TIFF_MIME }] } }),
          ],
        });
        const renderedBefore = renderedCountOf({
          stdout: akasha({ context, args: ['extraction'], environment: owner({ context }) }).stdout,
        });
        const imported = akasha({ context, args: ['import', '--plan', planPath], environment: owner({ context }) });
        const { rendered, lastSeen } = await renderedTiffOf({
          context,
          environment: owner({ context }),
          renderedBefore,
          attemptsLeft: REAL_RENDER_ATTEMPTS,
        });
        return verdict({
          condition: imported.status === 0 && rendered,
          detail: rendered
            ? 'the TIFF job reached rendered through the media container'
            : `the TIFF job never reached rendered; last seen: ${lastSeen}`,
          outcome: imported,
        });
      },
    },
    {
      name: 'real-rerun-attaches-media-added-later',
      group,
      run: async (context) => {
        const directory = workDirectory('real-backfill');
        writeFileSync(join(directory, 'receipt.png'), Buffer.from('fake png bytes for a backfill'));
        const reference = 'backfill:one';
        const textOnlyPlan = writePlan({ directory, lines: [realLine({ reference, body: { text: 'receipt without its photo' } })] });
        const first = akasha({ context, args: ['import', '--plan', textOnlyPlan], environment: owner({ context }) });
        const withPhotoPlan = writePlan({
          directory,
          lines: [
            realLine({
              reference,
              body: { text: 'receipt without its photo', mediaPaths: [{ path: 'receipt.png', mime: 'image/png' }] },
            }),
          ],
        });
        const outcome = akasha({ context, args: ['import', '--plan', withPhotoPlan], environment: owner({ context }) });
        return verdict({
          condition:
            first.status === 0 &&
            printedPatternOf({ key: OutputTextKey.ImportCounts, values: { created: 1 } }).test(first.stdout) &&
            outcome.status === 0 &&
            printedPatternOf({ key: OutputTextKey.ImportCounts, values: { created: 0 } }).test(outcome.stdout) &&
            printedPatternOf({ key: OutputTextKey.ImportAttachments, values: { attached: 1, attachable: 1 } }).test(outcome.stdout),
          detail: 'a finished plan with photos added later attaches them without a new source',
          outcome,
        });
      },
    },
    {
      name: 'real-extraction-reports-jobs-cleanly',
      group,
      run: async (context) => {
        const outcome = akasha({ context, args: ['extraction'], environment: owner({ context }) });
        const jobLines = extractionJobLinesOf({ stdout: outcome.stdout });
        return verdict({
          condition:
            outcome.status === 0 &&
            printedPatternOf({ key: OutputTextKey.ExtractionSummary }).test(outcome.stdout) &&
            jobLines.every((line) => isReasonPrinted({ line })),
          detail: 'the counts line is printed and every listed extraction job prints its reason',
          outcome,
        });
      },
    },
    {
      name: 'real-move-changes-box',
      group,
      run: async (context) => {
        const outcome = akasha({
          context,
          args: ['move', '--to', REAL_MOVE_TARGET_BOX, '--reference', 'diary:one'],
          environment: owner({ context }),
        });
        return verdict({
          condition:
            outcome.status === 0 && printedPatternOf({ key: OutputTextKey.MoveSummary, values: { moved: 1 } }).test(outcome.stdout),
          detail: 'one item moves box',
          outcome,
        });
      },
    },
    {
      name: 'real-export-writes-manifest-and-records',
      group,
      run: async (context) => {
        const outcome = akasha({ context, args: ['export', '--out', exportDirectory], environment: owner({ context }) });
        const isWritten = existsSync(join(exportDirectory, 'manifest.json')) && existsSync(join(exportDirectory, 'records.jsonl'));
        return verdict({ condition: outcome.status === 0 && isWritten, detail: 'export writes manifest and records', outcome });
      },
    },
    {
      name: 'real-restore-into-second-owner',
      group,
      run: async (context) => {
        const outcome = akasha({ context, args: ['import', '--from-export', exportDirectory], environment: restore({ context }) });
        return verdict({
          condition: outcome.status === 0 && printedPatternOf({ key: OutputTextKey.RestoreRestored }).test(outcome.stdout),
          detail: 'the export restores into a fresh owner',
          outcome,
        });
      },
    },
    {
      name: 'real-restore-rerun-restores-nothing',
      group,
      run: async (context) => {
        const outcome = akasha({ context, args: ['import', '--from-export', exportDirectory], environment: restore({ context }) });
        return verdict({
          condition:
            outcome.status === 0 && printedPatternOf({ key: OutputTextKey.RestoreRestored, values: { restored: 0 } }).test(outcome.stdout),
          detail: 'a second restore finds every record already there',
          outcome,
        });
      },
    },
    {
      name: 'real-verify-dry-run-calls-no-verifier',
      group,
      run: async (context) => {
        const outcome = akasha({ context, args: ['verify', '--box', BOX_SLUG, '--dry-run'], environment: owner({ context }) });
        return verdict({
          condition: outcome.status === 0 && printedPatternOf({ key: OutputTextKey.DryRunPrefix }).test(outcome.stdout),
          detail: 'verify dry run plans only',
          outcome,
        });
      },
    },
  ];
}

export function scenariosOf({ group }: { group: ScenarioGroup }): Scenario[] {
  if (group === ScenarioGroup.Cli) return cliScenarios();
  if (group === ScenarioGroup.MediaAbsent) return mediaAbsentScenarios();
  if (group === ScenarioGroup.MediaPresent) return mediaPresentScenarios();
  if (group === ScenarioGroup.Faults) return faultScenarios();
  if (group === ScenarioGroup.Expired) return expiredScenarios();
  if (group === ScenarioGroup.Interrupted) return interruptedScenarios();
  if (group === ScenarioGroup.Download) return downloadScenarios();
  if (group === ScenarioGroup.CorruptDownload) return corruptDownloadScenarios();
  if (group === ScenarioGroup.NonJson) return nonJsonScenarios();
  if (group === ScenarioGroup.Dropped) return droppedScenarios();
  if (group === ScenarioGroup.Real) return realScenarios();
  throw new Error(`unknown scenario group ${group}`);
}
