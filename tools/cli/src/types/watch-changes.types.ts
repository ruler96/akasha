export type WatchedFile = {
  path: string;
  sha256: string;
  size: number;
  mime: string | null;
  modifiedDate: string;
  modifiedAt: number;
};

export type SeenFile = { sha256: string; size: number; modifiedAt: number };

export type IdentifiedFile = WatchedFile & { mime: string };
