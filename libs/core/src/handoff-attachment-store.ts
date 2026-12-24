export enum HandoffAttachmentMime {
  PlainText = 'text/plain',
  Markdown = 'text/markdown',
  Pdf = 'application/pdf',
  Png = 'image/png',
  Jpeg = 'image/jpeg',
  Webp = 'image/webp',
}

export type HandoffAttachmentBlobStore = {
  write({ handoffId, sha256, body }: { handoffId: number; sha256: string; body: Uint8Array }): Promise<void>;
  readRange({
    handoffId,
    sha256,
    offset,
    length,
  }: {
    handoffId: number;
    sha256: string;
    offset: number;
    length: number;
  }): Promise<Uint8Array | null>;
  remove({ handoffId, sha256 }: { handoffId: number; sha256: string }): Promise<void>;
};
