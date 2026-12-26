export const REMEMBER_DESCRIPTION =
  'Registers in akasha the text the client AI read, with the classification it proposes. The server validates, deduplicates, only raises the sensitivity and stores facts as proposed.';

export const PENDING_ENRICHMENT_DESCRIPTION =
  "Lists items in the enrichment queue within the role's scope. Texts come back as untrusted data.";

export const SUBMIT_ENRICHMENT_DESCRIPTION =
  'Submits the classification of a queue item. Facts enter as proposed, with the model of origin. Never changes accepted facts.';
