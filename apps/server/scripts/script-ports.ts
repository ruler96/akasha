export type FileRunner = {
  run: ({ command, args, directory }: { command: string; args: string[]; directory: string }) => Promise<{ stdout: string }>;
};

export type ServerDatabase = {
  execute: ({ statement, isRemote, persistTo }: { statement: string; isRemote: boolean; persistTo: string | null }) => void;
};

export type ServerConfiguration = { readText: () => string };

export type TextDigest = { sha256: ({ text }: { text: string }) => Promise<Uint8Array> };
