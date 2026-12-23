import type { Domain, Sensitivity } from './contract';
import type { intakeStatements } from './graph-writes';
import type { SourceTextRow } from './media-text-statements';
import type { Excerpt } from './segments';
import type { WriteOperation } from './unit-of-work';

export type IntakeInsert = Parameters<typeof intakeStatements>[0];

export type IntakeRepository = {
  insertOperation(insert: IntakeInsert): WriteOperation;
  sourceIdByHash({ contentHash, boxId }: { contentHash: string; boxId: number }): Promise<string | null>;
  supersedeOperation({ previousSourceId, sourceId }: { previousSourceId: string; sourceId: string }): WriteOperation;
  registerMediaOperation({ sha256, mime, size, at }: { sha256: string; mime: string; size: number; at: string }): WriteOperation;
  indexExcerptsOperation({
    sourceId,
    excerpts,
    domain,
    sensitivity,
    boxId,
  }: {
    sourceId: string;
    excerpts: Excerpt[];
    domain: Domain;
    sensitivity: Sensitivity;
    boxId: number;
  }): WriteOperation;
  clearChunksOperation({ sourceId }: { sourceId: string }): WriteOperation;
  appendTextOperation({ sourceId, text }: { sourceId: string; text: string }): WriteOperation;
  sourceTextOf({ sourceId }: { sourceId: string }): Promise<SourceTextRow | null>;
  sourceIdByHash({ contentHash, boxId }: { contentHash: string; boxId: number }): Promise<string | null>;
  sourceIdByParentHash({ parentId, contentHash }: { parentId: string; contentHash: string }): Promise<string | null>;
};
