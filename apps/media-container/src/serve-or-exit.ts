import { BIND_FAILURE_EXIT_CODE } from './constants';

export async function serveOrExit({
  listen,
  port,
  report,
  setExitCode,
}: {
  listen: ({ port }: { port: number }) => Promise<number>;
  port: number;
  report: (message: string) => void;
  setExitCode: (code: number) => void;
}): Promise<void> {
  await listen({ port }).catch((error: Error) => {
    report(error.message);
    setExitCode(BIND_FAILURE_EXIT_CODE);
  });
}
