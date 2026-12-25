export interface RecordDigestPort {
  digestOf({ text }: { text: string }): Promise<string>;
  digestOfBytes({ bytes }: { bytes: Uint8Array<ArrayBuffer> }): Promise<string>;
}
