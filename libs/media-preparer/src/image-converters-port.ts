export interface ImageConverter {
  toJpeg(input: { inputPath: string; outputPath: string; maxWidth: number; quality: number; signal?: AbortSignal }): Promise<void>;
}
