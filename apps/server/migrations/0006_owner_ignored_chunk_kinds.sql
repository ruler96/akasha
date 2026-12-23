ALTER TABLE owners ADD COLUMN ignored_chunk_kinds TEXT NOT NULL DEFAULT '["code","template","technical-spec"]';
