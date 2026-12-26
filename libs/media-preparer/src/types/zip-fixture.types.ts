export type ZipEntryInput = {
  name: string;
  data: Buffer;
  method?: number;
  externalAttributes?: number;
  declaredSize?: number;
};
