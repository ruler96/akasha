export const IMPORT_SOURCES_DESCRIPTION =
  'Imports a batch of notes with their provenance through the same intake as remember. Each item carries an external reference and its original date: the same reference with the same content is skipped, with new content it becomes a new version that supersedes the old one. The verifier reads an item, in any box, only when it sets verify. One bad item never stops the batch. Owner only.';

export const ACCEPT_FACTS_DESCRIPTION =
  'Accepts every proposed fact and relationship of the chosen sources: by source ids, by external reference prefix, or both. With dryRun it only counts. Every source touched is audited. Owner only.';
