export type TextFileReader = { readText: ({ path }: { path: string }) => string };

export type PackageRunner = { runSync: ({ args }: { args: string[] }) => void };

export type FileRunner = {
  run: ({ command, args, directory }: { command: string; args: string[]; directory: string }) => Promise<{ stdout: string }>;
};
