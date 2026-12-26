import { type DevServer } from './types/script-ports.types';

export type DevServerLauncher = {
  start: ({ command, args, directory, logPath }: { command: string; args: string[]; directory: string; logPath: string }) => DevServer;
};
