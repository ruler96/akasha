import { LINE_SEPARATOR, recordsOfKind, type ExportedRecord } from '@akasha/client';
import { ExportRecordKind, OutputTextKey } from '@akasha/core';
import { ExportFileName, ISO_DATE_LENGTH, MARKDOWN_EXTENSION, SHORT_IDENTIFIER_LENGTH, SLUG_SEPARATOR } from './constants';
import { renderEntityDocument, renderSourceDocument } from './markdown';
import { slugify, uniquePath } from './slug';
import { CommandFailure } from './command-failure';

export type ExportFile = { path: string; content: string };

function requiredBoxOf<Item>({ lookup, key }: { lookup: Map<number, Item>; key: number }): Item {
  const item = lookup.get(key);
  if (item === undefined) throw new CommandFailure({ key: OutputTextKey.ExportBoxMissing, values: { id: key } });
  return item;
}

export function buildExportFiles({ records }: { records: ExportedRecord[] }): ExportFile[] {
  const boxes = new Map(recordsOfKind({ records, kind: ExportRecordKind.Box }).map((box) => [box.id, box]));
  const entities = recordsOfKind({ records, kind: ExportRecordKind.Entity });
  const aliases = recordsOfKind({ records, kind: ExportRecordKind.Alias });
  const facts = recordsOfKind({ records, kind: ExportRecordKind.Fact });
  const edges = recordsOfKind({ records, kind: ExportRecordKind.Edge });
  const commitments = recordsOfKind({ records, kind: ExportRecordKind.Commitment });
  const entityNames = new Map(entities.map((entity) => [entity.id, entity.canonicalName]));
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

  const entityFiles = entities.map((entity): ExportFile => {
    const box = requiredBoxOf({ lookup: boxes, key: entity.boxId });
    const name = uniquePath({
      directory: `${ExportFileName.EntitiesDirectory}/${box.slug}`,
      base: slugify({ text: entity.canonicalName }),
      suffix: String(entity.id),
      taken: takenPaths,
    });
    return {
      path: `${name}${MARKDOWN_EXTENSION}`,
      content: renderEntityDocument({
        entity,
        box,
        aliases: aliases.filter((alias) => alias.entityId === entity.id),
        facts: facts.filter((fact) => fact.subjectEntityId === entity.id),
        edges: edges.filter((edge) => edge.fromEntityId === entity.id || edge.toEntityId === entity.id),
        commitments: commitments.filter((commitment) => commitment.ownerEntityId === entity.id),
        entityNames,
      }),
    };
  });

  const rawRecords: ExportFile = {
    path: ExportFileName.Records,
    content: records.map((record) => JSON.stringify(record)).join(LINE_SEPARATOR) + LINE_SEPARATOR,
  };
  return [...sourceFiles, ...entityFiles, rawRecords];
}
