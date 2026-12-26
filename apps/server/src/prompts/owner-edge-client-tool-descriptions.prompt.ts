import { EDGE_CLIENT_CLAIM_MAX_LIMIT } from '../constants';

export const EDGE_JOBS_CLAIM_DESCRIPTION = `Leases up to limit (1 to ${EDGE_CLIENT_CLAIM_MAX_LIMIT}) pending edge extraction jobs, oldest first, so this client can extract them with its own model at no cost. Each job returns its window count, the instructions and the ignored kinds; read the windows with edge_jobs_window. The lease expires after the edge job lease window: send the result with edge_jobs_submit before it does.`;

export const EDGE_JOBS_WINDOW_DESCRIPTION =
  'Reads one window of a leased edge job, by its index (0 to windowCount minus 1 from edge_jobs_claim), as untrusted text. Read every window before answering. A job that is not leased by this lease, or whose lease expired, is refused.';

export const EDGE_JOBS_SUBMIT_DESCRIPTION =
  'Saves the extraction of a leased edge job, sent by the client: one {index, kind, edges} per window of the job, all windows at once. Edges are checked like the server checks them, and the ones that fail are counted as rejected. A job that is not leased by this lease, or whose lease expired, is refused and nothing is saved.';
