import type { UploadStep } from '../media-multipart';

export type UploadRoute = { sha256: string; step: UploadStep; uploadId: string | null; partNumber: number | null };
