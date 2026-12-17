import { SearchKind } from './graph-enums';

export const TITLE_INDEX_SCHEMA_SQL = `INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity, box_id)
SELECT title, '${SearchKind.Title}', id, id, domain, sensitivity, box_id FROM sources;
`;
