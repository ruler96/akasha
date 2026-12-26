export type FileSystem = {
  exists({ path }: { path: string }): boolean;
  readText({ path }: { path: string }): string;
  writeText({ path, text }: { path: string; text: string }): void;
};
