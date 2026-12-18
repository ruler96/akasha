import { AgentRole, type Domain, type Sensitivity } from './contract';
import { assessIntake } from './intake-floor';
import { SENSITIVITY_ORDER } from './policy';
import { excerptStatements } from './graph-writes';
import { Divergence, AuditedTable } from './graph-enums';
import { auditStatement } from './role-queries';
import { segmentsOf, type Excerpt } from './segments';
import type { SqlStatement } from './sql-database';
import { MediaExtractionAction } from './media-extraction';
import { MEDIA_LABEL_HASH_LENGTH } from './constants';

export type SourceTextRow = {
  sourceId: string;
  text: string;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  divergences: string;
};

const BLOCK_SEPARATOR = '\n';

export function sourceTextStatement({ sourceId }: { sourceId: string }): SqlStatement {
  return {
    sql: `SELECT q.source_id AS sourceId, q.text AS text, s.domain AS domain, s.sensitivity AS sensitivity, s.box_id AS boxId, s.divergences AS divergences
      FROM enrichment_queue q JOIN sources s ON s.id = q.source_id WHERE q.source_id = ?`,
    params: [sourceId],
  };
}

export function mediaLabelOf({ sha256 }: { sha256: string }): string {
  return `[media ${sha256.slice(0, MEDIA_LABEL_HASH_LENGTH)}]`;
}

function shiftedExcerpts({ excerpts, offset }: { excerpts: Excerpt[]; offset: number }): Excerpt[] {
  return excerpts.map(({ quote, spanStart, spanEnd }) => ({ quote, spanStart: spanStart + offset, spanEnd: spanEnd + offset }));
}

// NB ADR 0015: extracted text joins its source as one labelled block, indexed in the source's own box; the floor records a divergence and never moves the source.
export function extractedTextStatements({
  current,
  sha256,
  extracted,
  at,
}: {
  current: SourceTextRow;
  sha256: string;
  extracted: string;
  at: string;
}): SqlStatement[] {
  const block = `${mediaLabelOf({ sha256 })}${BLOCK_SEPARATOR}${extracted}`;
  const separator = current.text.length === 0 ? '' : BLOCK_SEPARATOR;
  const offset = current.text.length + separator.length;
  const excerpts = shiftedExcerpts({ excerpts: segmentsOf({ text: block }), offset });
  const textStatement: SqlStatement = {
    sql: 'UPDATE enrichment_queue SET text = text || ? WHERE source_id = ?',
    params: [`${separator}${block}`, current.sourceId],
  };
  const indexStatements = excerptStatements({
    sourceId: current.sourceId,
    excerpts,
    domain: current.domain,
    sensitivity: current.sensitivity,
    boxId: current.boxId,
  });
  return [textStatement, ...indexStatements, ...floorStatements({ current, extracted, at })];
}

function floorStatements({ current, extracted, at }: { current: SourceTextRow; extracted: string; at: string }): SqlStatement[] {
  const assessment = assessIntake({ text: extracted, domain: current.domain, proposedSensitivity: current.sensitivity });
  const isRaised = SENSITIVITY_ORDER.indexOf(assessment.sensitivity) > SENSITIVITY_ORDER.indexOf(current.sensitivity);
  if (!isRaised) return [];
  const divergences = [...(JSON.parse(current.divergences) as Divergence[]), Divergence.HigherSensitivity];
  return [
    { sql: 'UPDATE sources SET divergences = ? WHERE id = ?', params: [JSON.stringify(divergences), current.sourceId] },
    auditStatement({
      role: AgentRole.Owner,
      action: MediaExtractionAction.Extracted,
      table: AuditedTable.Sources,
      target: current.sourceId,
      detail: `extracted text needs sensitivity ${assessment.sensitivity}`,
      domain: current.domain,
      sensitivity: current.sensitivity,
      boxId: current.boxId,
      at,
    }),
  ];
}
