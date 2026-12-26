import { recordsOfKind, type ExportedRecord } from '@akasha/client';
import { ExportRecordKind, OutputTextKey, type ExportFormat, LINE_SEPARATOR } from '@akasha/core';
import { ExportFileName, ISO_DATE_LENGTH, MARKDOWN_EXTENSION, SHORT_IDENTIFIER_LENGTH, SLUG_SEPARATOR } from './constants';
import { renderEntityDocument, renderSourceDocument } from './markdown';
import { slugify, uniquePath } from './slug';
import { CommandFailure } from './command-failure';
import type { ExportFile } from './types/export-files.types';

function requiredBoxOf<Item>({ lookup, key }: { lookup: Map<number, Item>; key: number }): Item {
  const item = lookup.get(key);
  if (item === undefined) throw new CommandFailure({ key: OutputTextKey.ExportBoxMissing, values: { id: key } });
  return item;
}

export function buildExportFiles({ format, records }: { format: ExportFormat; records: ExportedRecord[] }): ExportFile[] {
  const boxes = new Map(recordsOfKind({ records, kind: ExportRecordKind.Box }).map((box) => [box.id, box]));
  const entityNameRecords = recordsOfKind({ records, kind: ExportRecordKind.EntityName });
  const aliases = recordsOfKind({ records, kind: ExportRecordKind.Alias });
  const facts = recordsOfKind({ records, kind: ExportRecordKind.Fact });
  const edges = recordsOfKind({ records, kind: ExportRecordKind.Edge });
  const commitments = recordsOfKind({ records, kind: ExportRecordKind.Commitment });
  const entityNames = new Map(entityNameRecords.map((entityName) => [entityName.entityId, entityName.name]));
  const takenPaths = new Set<string>();

  const sourceFiles = recordsOfKind({ records, kind: ExportRecordKind.Source }).map((source): ExportFile => {
    const box = requiredBoxOf({ lookup: boxes, key: source.boxId });
    const date = slugify({ text: source.occurredAt === null ? source.ingestedAt.slice(0, ISO_DATE_LENGTH) : source.occurredAt });
    const base = [date, slugify({ text: source.title })].filter((part) => part !== '').join(SLUG_SEPARATOR);
    const name = uniquePath({
      directory: box.slug,
      base,
      suffix: slugify({ text: source.id.slice(0, SHORT_IDENTIFIER_LENGTH) }),
      taken: takenPaths,
    });
    return {
      path: `${name}${MARKDOWN_EXTENSION}`,
      content: renderSourceDocument({
        source,
        box,
        facts: facts.filter((fact) => fact.sourceId === source.id),
        edges: edges.filter((edge) => edge.sourceId === source.id),
        entityNames,
      }),
    };
  });

  const entityFiles = entityNameRecords.map((entityName): ExportFile => {
    const box = requiredBoxOf({ lookup: boxes, key: entityName.boxId });
    const name = uniquePath({
      directory: `${ExportFileName.EntitiesDirectory}/${box.slug}`,
      base: slugify({ text: entityName.name }),
      suffix: String(entityName.entityId),
      taken: takenPaths,
    });
    return {
      path: `${name}${MARKDOWN_EXTENSION}`,
      content: renderEntityDocument({
        entity: entityName,
        box,
        aliases: aliases.filter((alias) => alias.entityId === entityName.entityId && alias.boxId === entityName.boxId),
        facts: facts.filter((fact) => fact.subjectEntityId === entityName.entityId && fact.boxId === entityName.boxId),
        edges: edges.filter(
          (edge) =>
            (edge.fromEntityId === entityName.entityId || edge.toEntityId === entityName.entityId) && edge.boxId === entityName.boxId,
        ),
        commitments: commitments.filter(
          (commitment) => commitment.ownerEntityId === entityName.entityId && commitment.boxId === entityName.boxId,
        ),
        entityNames,
      }),
    };
  });

  const rawRecords: ExportFile = {
    path: ExportFileName.Records,
    content: [format, ...records].map((record) => JSON.stringify(record)).join(LINE_SEPARATOR) + LINE_SEPARATOR,
  };
  return [...sourceFiles, ...entityFiles, rawRecords];
}
