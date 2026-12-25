import { dirname, extname, resolve } from 'node:path';
import {
  DEFAULT_LOCALE,
  importItemSchema,
  MEDIA_SHA256_PATTERN,
  OVERSIZED_TEXT_POINTER_PREFIX,
  TEXT_MAX_LENGTH,
  OutputTextKey,
  outputTemplateOf,
  SymlinkPolicy,
  type FileSystem,
  type RecordDigestPort,
} from '@akasha/core';
import { z } from 'zod';
import { MediaMime } from '@akasha/media-preparer';
import { IMPORT_FILE_MAX_BYTES, INLINE_TEXT_MAX_BYTES, JSON_LINES_SEPARATOR, JsonFileExtension } from './constants';
import { describeMediaFile, describeMemoryFile, type MediaFile } from './media-file';
import { CommandFailure, errorTextOf } from './command-failure';

export type PreparedItem = {
  item: Record<string, unknown>;
  externalReference: string;
  contentHash: string;
  verify: boolean;
  textLength: number;
  mediaFiles: MediaFile[];
};

export type Preparation = { items: PreparedItem[] };

const mediaPathSchema = z.object({ path: z.string().min(1), mime: z.string().min(1) });
const planLineSchema = z.looseObject({
  externalReference: z.string().min(1),
  text: z.string().min(1).optional(),
  path: z.string().min(1).optional(),
  mediaPaths: z.array(mediaPathSchema).optional(),
  media: z.array(z.string().regex(MEDIA_SHA256_PATTERN)).optional(),
  verify: z.boolean().optional(),
});

type PlanLine = z.infer<typeof planLineSchema>;

const PLAN_ONLY_FIELDS = ['path', 'mediaPaths', 'media', 'text'];
const UTF8_ENCODING = 'utf-8';

function listOf<Item>({ items }: { items: Item[] | undefined }): Item[] {
  return items === undefined ? [] : items;
}

async function textOf({ line, directory, fileSystem }: { line: PlanLine; directory: string; fileSystem: FileSystem }): Promise<string> {
  const { text, path } = line;
  if (text !== undefined && path !== undefined) throw new CommandFailure({ key: OutputTextKey.ImportPlanTextAndPath, values: {} });
  if (text !== undefined) return text;
  if (path === undefined) throw new CommandFailure({ key: OutputTextKey.ImportPlanTextOrPath, values: {} });
  const fromFile = await readUtf8File({ path: resolve(directory, path), fileSystem });
  if (fromFile.length === 0) throw new CommandFailure({ key: OutputTextKey.FileEmpty, values: { path } });
  if (isJsonPath({ path }) || isJsonDocument({ text: fromFile }))
    throw new CommandFailure({ key: OutputTextKey.ImportPlanJsonPath, values: { path } });
  return fromFile;
}

function isJsonPath({ path }: { path: string }): boolean {
  return Object.values(JsonFileExtension).some((extension) => extension === extname(path));
}

function isJsonDocument({ text }: { text: string }): boolean {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null;
  } catch {
    return false;
  }
}

function isOversizedText({ text }: { text: string }): boolean {
  return text.length > TEXT_MAX_LENGTH || Buffer.byteLength(text, 'utf8') > INLINE_TEXT_MAX_BYTES;
}

function pointerTextOf({ textFile }: { textFile: MediaFile }): string {
  return `${OVERSIZED_TEXT_POINTER_PREFIX}${textFile.sha256}`;
}

function oversizedTextFileOf({ text, digest }: { text: string; digest: RecordDigestPort }): Promise<MediaFile> {
  return describeMemoryFile({ bytes: Buffer.from(text, 'utf8'), mime: MediaMime.Text, digest });
}

async function prepareLine({
  line,
  directory,
  fileSystem,
  digest,
}: {
  line: PlanLine;
  directory: string;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
}): Promise<PreparedItem> {
  const { mediaPaths, media } = line;
  const fields = Object.fromEntries(Object.entries(line).filter(([key]) => !PLAN_ONLY_FIELDS.includes(key)));
  const text = await textOf({ line, directory, fileSystem });
  const fileMedia = await Promise.all(
    listOf({ items: mediaPaths }).map((file) => describeMediaFile({ fileSystem, path: resolve(directory, file.path), mime: file.mime })),
  );
  const textFile = isOversizedText({ text }) ? await oversizedTextFileOf({ text, digest }) : null;
  const mediaFiles = textFile === null ? fileMedia : [...fileMedia, textFile];
  const itemText = textFile === null ? text : pointerTextOf({ textFile });
  const hashes = [...new Set([...listOf({ items: media }), ...mediaFiles.map((file) => file.sha256)])];
  return {
    item: { ...fields, text: itemText, media: hashes },
    externalReference: line.externalReference,
    contentHash: await digest.digestOf({ text }),
    verify: line.verify === true,
    textLength: text.length,
    mediaFiles,
  };
}

export async function readUtf8File({
  path,
  maxBytes = IMPORT_FILE_MAX_BYTES,
  fileSystem,
}: {
  path: string;
  maxBytes?: number;
  fileSystem: FileSystem;
}): Promise<string> {
  const { size } = await fileSystem.statOf({ path });
  if (size > maxBytes) throw new CommandFailure({ key: OutputTextKey.FileTooLarge, values: { path, bytes: maxBytes } });
  const bytes = await fileSystem.readBytes({ path, symlinkPolicy: SymlinkPolicy.Follow });
  try {
    return new TextDecoder(UTF8_ENCODING, { fatal: true }).decode(bytes);
  } catch {
    throw new CommandFailure({ key: OutputTextKey.FileNotUtf8, values: { path } });
  }
}

type PlanProblem = { lineNumber: number; reason: unknown };

const PROBLEM_SEPARATOR = '\n';

function planProblemsTextOf({ problems, locale }: { problems: PlanProblem[]; locale: string }): string {
  return problems
    .map(
      ({ lineNumber, reason }) =>
        outputTemplateOf({
          key: OutputTextKey.ImportPlanLine,
          locale,
          values: { lineNumber, reason: errorTextOf({ error: reason, locale }) },
        }).text,
    )
    .join(PROBLEM_SEPARATOR);
}

export class ImportPlanFailure extends CommandFailure {
  readonly problems: PlanProblem[];

  constructor({ problems }: { problems: PlanProblem[] }) {
    super({ key: OutputTextKey.ImportPlanProblems, values: { lines: planProblemsTextOf({ problems, locale: DEFAULT_LOCALE }) } });
    this.problems = problems;
  }

  override textOf({ locale }: { locale: string }): string {
    return planProblemsTextOf({ problems: this.problems, locale });
  }
}

type NumberedLine = { content: string; number: number };

type LineOutcome = { prepared: PreparedItem | null; problem: PlanProblem | null };

function reasonOf({ error }: { error: z.ZodError<unknown> }): string {
  return error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
}

function validationProblemOf({ prepared, number }: { prepared: PreparedItem; number: number }): PlanProblem | null {
  const validation = importItemSchema.safeParse(prepared.item);
  if (validation.success) return null;
  return { lineNumber: number, reason: reasonOf({ error: validation.error }) };
}

async function outcomeOf({
  line,
  directory,
  fileSystem,
  digest,
}: {
  line: NumberedLine;
  directory: string;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
}): Promise<LineOutcome> {
  try {
    const prepared = await prepareLine({ line: planLineSchema.parse(JSON.parse(line.content)), directory, fileSystem, digest });
    const problem = validationProblemOf({ prepared, number: line.number });
    return { prepared: problem === null ? prepared : null, problem };
  } catch (error) {
    return { prepared: null, problem: { lineNumber: line.number, reason: error } };
  }
}

export async function readPlan({
  path,
  fileSystem,
  digest,
}: {
  path: string;
  fileSystem: FileSystem;
  digest: RecordDigestPort;
}): Promise<Preparation> {
  const directory = dirname(resolve(path));
  const numbered = (await readUtf8File({ path, fileSystem }))
    .split(JSON_LINES_SEPARATOR)
    .map((content, index) => ({ content, number: index + 1 }))
    .filter(({ content }) => content.trim() !== '');
  const outcomes = await Promise.all(numbered.map((line) => outcomeOf({ line, directory, fileSystem, digest })));
  const problems = outcomes.flatMap(({ problem }) => (problem === null ? [] : [problem]));
  if (problems.length > 0) {
    throw new ImportPlanFailure({ problems });
  }
  return { items: outcomes.flatMap(({ prepared }) => (prepared === null ? [] : [prepared])) };
}
