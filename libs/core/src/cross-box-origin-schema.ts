import { FactStatus, ReviewOrigin } from './graph-enums';
export function ownBoxTextSql({ column, groupBoxIdSql }: { column: string; groupBoxIdSql: string }): string {
  return `CASE WHEN (SELECT s.box_id FROM sources s WHERE s.id = e.source_id) = ${groupBoxIdSql} THEN e.${column} END`;
}

export const CROSS_BOX_ORIGIN_NORMALIZATION_SQL = `CREATE TABLE cross_box_edge_ids AS
SELECT DISTINCT o.edge_id AS edge_id FROM edge_origins_unified o
JOIN sources s ON s.id = o.source_id JOIN edges_unified x ON x.id = o.edge_id
WHERE s.box_id <> x.box_id;
INSERT OR IGNORE INTO edges_unified (from_entity_id, to_entity_id, relation, label, valid_from, valid_from_origin, valid_to, confidence, origin_model, status, evidence, source_id, review_origin, domain, sensitivity, box_id)
SELECT e.from_entity_id, e.to_entity_id, e.relation, ${ownBoxTextSql({ column: 'label', groupBoxIdSql: 'p.group_box_id' })}, e.valid_from, e.valid_from_origin,
  ${ownBoxTextSql({ column: 'valid_to', groupBoxIdSql: 'p.group_box_id' })}, NULL, e.origin_model, '${FactStatus.Proposed}',
  ${ownBoxTextSql({ column: 'evidence', groupBoxIdSql: 'p.group_box_id' })},
  (SELECT o.source_id FROM edge_origins_unified o JOIN sources s ON s.id = o.source_id WHERE o.edge_id = e.id AND s.box_id = p.group_box_id ORDER BY o.id LIMIT 1),
  '${ReviewOrigin.Owner}', (SELECT domain FROM boxes WHERE id = p.group_box_id), (SELECT sensitivity FROM boxes WHERE id = p.group_box_id), p.group_box_id
FROM (SELECT DISTINCT o.edge_id AS edge_id, s.box_id AS group_box_id FROM edge_origins_unified o
  JOIN sources s ON s.id = o.source_id JOIN cross_box_edge_ids c ON c.edge_id = o.edge_id
  JOIN edges_unified x ON x.id = o.edge_id WHERE s.box_id <> x.box_id) p
JOIN edges_unified e ON e.id = p.edge_id;
UPDATE edge_origins_unified SET edge_id = (SELECT t.id FROM edges_unified t JOIN edges_unified e ON e.id = edge_origins_unified.edge_id
  JOIN sources s ON s.id = edge_origins_unified.source_id
  WHERE t.box_id = s.box_id AND t.from_entity_id = e.from_entity_id AND t.to_entity_id = e.to_entity_id AND t.relation = e.relation AND t.valid_from = e.valid_from)
WHERE EXISTS (SELECT 1 FROM sources s JOIN edges_unified e ON e.id = edge_origins_unified.edge_id
  WHERE s.id = edge_origins_unified.source_id AND s.box_id <> e.box_id);
UPDATE edges_unified SET source_id = (SELECT o.source_id FROM edge_origins_unified o JOIN sources s ON s.id = o.source_id
  WHERE o.edge_id = edges_unified.id AND s.box_id = edges_unified.box_id ORDER BY o.id LIMIT 1)
WHERE (SELECT s.box_id FROM sources s WHERE s.id = edges_unified.source_id) <> edges_unified.box_id
  AND EXISTS (SELECT 1 FROM edge_origins_unified o JOIN sources s ON s.id = o.source_id WHERE o.edge_id = edges_unified.id AND s.box_id = edges_unified.box_id);
DELETE FROM edges_unified WHERE id IN (SELECT edge_id FROM cross_box_edge_ids)
  AND NOT EXISTS (SELECT 1 FROM edge_origins_unified o WHERE o.edge_id = edges_unified.id);
DROP TABLE cross_box_edge_ids;
`;
