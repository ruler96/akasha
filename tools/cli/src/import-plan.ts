import { createHash } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { MEDIA_SHA256_PATTERN, replayOf, type ReplayBox } from '@akasha/core';
import { z } from 'zod';
import { ExportFileName, JSON_LINES_SEPARATOR, MEDIA_DIRECTORY } from './constants';
import { describeMediaFile, type MediaFile } from './media-client';
import { exportRecordSchema } from './records';

export type PreparedItem = {
  item: Record<string, unknown>;
  externalReference: string;
  contentHash: string;
  verify: boolean;
  textLength: number;
  mediaFiles: MediaFile[];
};

export type Preparation = { items: PreparedItem[]; boxes: ReplayBox[] };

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

function contentHashOf({ text }: { text: string }): string {
  return createHash('sha256').update(text).digest('hex');
}

function listOf<Item>({ items }: { items: Item[] | undefined }): Item[] {
  return items === undefined ? [] : items;
}

async function textOf({ line, directory }: { line: PlanLine; directory: string }): Promise<string> {
  const { text, path } = line;
  if (text !== undefined && path !== undefined) throw new Error('give either text or path, not both');
  if (text !== undefined) return text;
  if (path === undefined) throw new Error('give text or path');
  const fromFile = await readFile(resolve(directory, path), 'utf8');
  if (fromFile.length === 0) throw new Error(`${path} is empty`);
  return fromFile;
}

async function prepareLine({ line, directory }: { line: PlanLine; directory: string }): Promise<PreparedItem> {
  const { mediaPaths, media } = line;
  const fields = Object.fromEntries(Object.entries(line).filter(([key]) => !PLAN_ONLY_FIELDS.includes(key)));
  const text = await textOf({ line, directory });
  const mediaFiles = await Promise.all(
    listOf({ items: mediaPaths }).map((file) => describeMediaFile({ path: resolve(directory, file.path), mime: file.mime })),
  );
  const hashes = [...listOf({ items: media }), ...mediaFiles.map((file) => file.sha256)];
  return {
    item: { ...fields, text, media: hashes },
    externalReference: line.externalReference,
    contentHash: contentHashOf({ text }),
    verify: line.verify === true,
    textLength: text.length,
    mediaFiles,
  };
}

export async function readPlan({ path }: { path: string }): Promise<Preparation> {
  const directory = dirname(resolve(path));
  const numbered = (await readFile(path, 'utf8'))
    .split(JSON_LINES_SEPARATOR)
    .map((content, index) => ({ content, number: index + 1 }))
    .filter(({ content }) => content.trim() !== '');
  const items = await Promise.all(
    numbered.map(async ({ content, number }) => {
      try {
        return await prepareLine({ line: planLineSchema.parse(JSON.parse(content)), directory });
      } catch (error) {
        throw new Error(`Plan line ${number}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }),
  );
  return { items, boxes: [] };
}

async function assertPresent({ path }: { path: string }): Promise<void> {
  try {
    await access(path);
  } catch {
    throw new Error(`${path} is missing; export with --with-media to replay the media`);
  }
}

export async function readExportReplay({ directory }: { directory: string }): Promise<Preparation> {
  const lines = (await readFile(join(directory, ExportFileName.Records), 'utf8')).split(JSON_LINES_SEPARATOR).filter((line) => line !== '');
  const replay = replayOf({ records: lines.map((line) => exportRecordSchema.parse(JSON.parse(line))) });
  const items = await Promise.all(
    replay.items.map(async (replayItem): Promise<PreparedItem> => {
      const mediaFiles = await Promise.all(
        replayItem.media.map(async (sha256): Promise<MediaFile> => {
          const entry = replay.media.find((candidate) => candidate.sha256 === sha256);
          if (entry === undefined) throw new Error(`Media ${sha256} has no record in the export`);
          const path = join(directory, MEDIA_DIRECTORY, sha256);
          await assertPresent({ path });
          return { sha256, mime: entry.mime, path };
        }),
      );
      return {
        item: { ...replayItem },
        externalReference: replayItem.externalReference,
        contentHash: contentHashOf({ text: replayItem.text }),
        verify: false,
        textLength: replayItem.text.length,
        mediaFiles,
      };
    }),
  );
  return { items, boxes: replay.boxes };
}
