import { EntityRole, ValidFromOrigin } from './graph-enums';
import { sqlList } from './boxes-schema';

export const OWNER_EDGES_SCHEMA_SQL = `ALTER TABLE entities ADD COLUMN role TEXT NOT NULL DEFAULT '${EntityRole.None}'
  CHECK (role IN (${sqlList({ values: Object.values(EntityRole) })}));
CREATE UNIQUE INDEX entities_one_owner_per_box ON entities (box_id) WHERE role = '${EntityRole.Owner}';
ALTER TABLE edges ADD COLUMN valid_from_origin TEXT NOT NULL DEFAULT '${ValidFromOrigin.Ingestion}'
  CHECK (valid_from_origin IN (${sqlList({ values: Object.values(ValidFromOrigin) })}));`;
