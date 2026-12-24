// NB a restore stages the text parts of a record larger than one request here until its last part arrives; the record is applied in one transaction and an abandoned restore drops them.
export const RESTORE_PART_SCHEMA_SQL = `CREATE TABLE restore_part (
  record_kind TEXT NOT NULL,
  old_id TEXT NOT NULL,
  part_offset INTEGER NOT NULL,
  part_length INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  PRIMARY KEY (record_kind, old_id, part_offset)
) STRICT;
`;
