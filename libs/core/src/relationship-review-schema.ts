import { ReviewOrigin } from './graph-enums';
import { sqlList } from './boxes-schema';

export const RELATIONSHIP_REVIEW_SCHEMA_SQL = `ALTER TABLE edges ADD COLUMN review_origin TEXT NOT NULL DEFAULT '${ReviewOrigin.Owner}'
  CHECK (review_origin IN (${sqlList({ values: Object.values(ReviewOrigin) })}))`;
