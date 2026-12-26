export interface MediaAiPort {
  markdownOf(input: { name: string; mime: string; bytes: ArrayBuffer }): Promise<string>;
  describeImage(input: { mime: string; bytes: ArrayBuffer; prompt: string }): Promise<string | null>;
  transcribe(input: { bytes: ArrayBuffer; language: string }): Promise<string>;
}
