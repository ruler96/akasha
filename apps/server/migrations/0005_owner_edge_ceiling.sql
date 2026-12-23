ALTER TABLE owners ADD COLUMN edge_ceiling TEXT;
UPDATE owners SET edge_ceiling = 'personal' WHERE edge_ceiling IS NULL;
