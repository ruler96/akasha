export type PreparationInput = {
  inputPath: string;
  mime: string;
  size: number;
  label: string;
  directory: string;
  extractText: boolean;
  fromPage: number;
  signal?: AbortSignal;
};

export type PreparedRendition = { path: string; mime: string };

export type PageBatch = { nextPage: number | null; pageTotal: number };

export type PreparedMedia = { renditions: PreparedRendition[]; note: string | null; pageBatch: PageBatch | null };

export type TilingInput = Omit<PreparationInput, 'extractText' | 'fromPage'> & { bandCount: number };

export type CroppedBands = { renditions: PreparedRendition[]; failure: unknown };
