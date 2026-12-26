export type MediaJobInspectionPort = {
  jobStatus({ sourceId }: { sourceId: string }): Promise<string | null>;
};
