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

export const RENDITION_MIMES: string[] = ['audio/mpeg', 'image/png', 'image/jpeg'];
