export type BandBounds = { top: number; bottom: number };

export type FrameDigest = { path: string; digest: string };

export type PdfBatchRange = { firstPage: number; lastPage: number };

export type ScannedBatch = { renderedPages: number[]; nextPage: number | null };
