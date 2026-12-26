import { describe, expect, it } from 'vitest';
import { BIND_FAILURE_EXIT_CODE } from './constants';
import { serveOrExit } from './serve-or-exit';

const HOST = '0.0.0.0';
const PORT = 8080;
const EADDRINUSE_MESSAGE = 'listen EADDRINUSE: address already in use :::8080';
const STACK_FRAME_MARKER = '    at ';

describe('serve or exit', () => {
  it('stays up without reporting or exiting when listen resolves', async () => {
    const reports: string[] = [];
    const exitCodes: number[] = [];
    await serveOrExit({
      listen: async () => PORT,
      host: HOST,
      port: PORT,
      report: (message) => reports.push(message),
      setExitCode: (code) => exitCodes.push(code),
    });
    expect({ reports, exitCodes }).toEqual({ reports: [], exitCodes: [] });
  });

  it('reports the bind error without a stack and sets the exit code when listen rejects', async () => {
    const reports: string[] = [];
    const exitCodes: number[] = [];
    await serveOrExit({
      listen: () => Promise.reject(new Error(EADDRINUSE_MESSAGE)),
      host: HOST,
      port: PORT,
      report: (message) => reports.push(message),
      setExitCode: (code) => exitCodes.push(code),
    });
    expect(exitCodes).toEqual([BIND_FAILURE_EXIT_CODE]);
    expect(reports).toEqual([EADDRINUSE_MESSAGE]);
    expect(reports[0]).not.toContain(STACK_FRAME_MARKER);
  });
});
