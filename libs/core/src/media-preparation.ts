export enum MediaPreparationStatus {
  Pending = 'pending',
  Running = 'running',
  Done = 'done',
  Failed = 'failed',
}

export enum MediaRenderer {
  Server = 'server',
  Client = 'client',
}

export enum AttachmentOutcome {
  Attached = 'attached',
  AttachedWithExceptions = 'attached_with_exceptions',
  Unchanged = 'unchanged',
  Error = 'error',
}

export const RENDITION_MIMES: string[] = ['audio/mpeg', 'image/png', 'image/jpeg'];
