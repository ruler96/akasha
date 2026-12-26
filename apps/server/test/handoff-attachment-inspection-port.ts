export type HandoffAttachmentInspectionPort = {
  readCount({ handoffId }: { handoffId: number }): Promise<number>;
  attachmentRowCount({ handoffId }: { handoffId: number }): Promise<number>;
};
