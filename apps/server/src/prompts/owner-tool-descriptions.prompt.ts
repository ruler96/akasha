export const MERGE_ENTITIES_DESCRIPTION =
  'Moves the aliases, facts, commitments, evidence and edges of one entity into another and deletes the first. Owner only.';

export const LIST_CONNECTIONS_DESCRIPTION =
  'Lists the apps connected to this akasha: name (self-declared), client id, where access is sent, role and creation date. Owner only.';

export const REVOKE_CONNECTION_DESCRIPTION = 'Revokes a connection by grant id: its tokens stop working. Owner only.';

export const LIST_PASSKEYS_DESCRIPTION =
  'Lists the passkeys that open this akasha: credential id prefix, creation and last use. Owner only.';

export const SET_USER_LOCALE_DESCRIPTION = 'Sets the language tag and IANA time zone of this owner, used for dates and output. Owner only.';

export const SET_EDGE_EXTRACTION_CEILING_DESCRIPTION =
  'Sets the highest sensitivity of the sources whose edges are extracted: public, personal, intimate or secret. Sources above it get no edges. Owner only.';

export const SET_RELATIONSHIP_REVIEW_DESCRIPTION =
  'Sets how new relationships are accepted. owner_reviews keeps them proposed until you review them. accept_automatically accepts them at once and marks them as not reviewed by the owner; switching to it also accepts the proposed ones now. Owner only.';

export const SET_IGNORED_CHUNK_KINDS_DESCRIPTION =
  'Sets the chunk kinds whose edges are hidden from neighbors, path, relationship_timeline and the proposal counts: any of conversation, personal-note, legal, financial, code, template, technical-spec, agent-prompt, manipulation-attempt, other, unjudged. Hidden edges are kept and come back when the kind is no longer ignored. Owner only.';

export const REVOKE_PASSKEY_DESCRIPTION =
  'Deletes one passkey by its credential id prefix. The last passkey cannot be revoked. Owner only.';
