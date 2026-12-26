import { BIND_FAILURE_EXIT_CODE } from './constants';

export async function serveOrExit({
  listen,
  host,
  port,
  report,
  setExitCode,
}: {
  listen: ({ host, port }: { host: string; port: number }) => Promise<number>;
  host: string;
  port: number;
  report: (message: string) => void;
  setExitCode: (code: number) => void;
}): Promise<void> {
  await listen({ host, port }).catch((error: Error) => {
    report(error.message);
    setExitCode(BIND_FAILURE_EXIT_CODE);
  });
}
