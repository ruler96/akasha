export type ProviderBudget = <Value>({ work }: { work: Promise<Value> }) => Promise<Value>;

export type MediaAiPort = {
  markdownOf: ({ name, mime, bytes }: { name: string; mime: string; bytes: ArrayBuffer }) => Promise<string>;
  visionTextOf: ({ mime, bytes, prompt }: { mime: string; bytes: ArrayBuffer; prompt: string }) => Promise<string | null>;
  transcriptOf: ({ bytes, language }: { bytes: ArrayBuffer; language: string }) => Promise<string>;
};
