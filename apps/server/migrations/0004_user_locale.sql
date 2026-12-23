ALTER TABLE owners ADD COLUMN locale TEXT;
ALTER TABLE owners ADD COLUMN locale_source TEXT;
ALTER TABLE owners ADD COLUMN time_zone TEXT;
ALTER TABLE owners ADD COLUMN time_zone_source TEXT;
UPDATE owners SET locale = 'en-US', locale_source = 'fallback', time_zone = 'UTC', time_zone_source = 'fallback' WHERE locale IS NULL;
