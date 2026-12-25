import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { MediaPreparation, MediaTiler } from '@akasha/media-preparer';
import { BIND_FAILURE_EXIT_CODE } from '../constants';
import { serveOrExit } from '../serve-or-exit';
import { mediaServerOf } from './media-service';

const EPHEMERAL_PORT = 0;
const STACK_FRAME_MARKER = '    at ';
const EADDRINUSE_CODE = 'EADDRINUSE';
const preparer: MediaPreparation = async () => ({ renditions: [], note: null, pageBatch: null });
const tiler: MediaTiler = async () => [];

describe('serve or exit', () => {
  it('stays up without reporting or exiting when the port is free', async () => {
    const reports: string[] = [];
    const exitCodes: number[] = [];
    const mediaServer = mediaServerOf({ preparer, tiler, workDirectory: join(tmpdir(), 'serve-or-exit') });
    await serveOrExit({
      listen: mediaServer.listen,
      port: EPHEMERAL_PORT,
      report: (message) => reports.push(message),
      setExitCode: (code) => exitCodes.push(code),
    });
    await mediaServer.close();
    expect({ reports, exitCodes }).toEqual({ reports: [], exitCodes: [] });
  });

  it('reports the bind error without a stack and sets the exit code when the port is taken', async () => {
    const reports: string[] = [];
    const exitCodes: number[] = [];
    const occupier = createServer();
    await new Promise<void>((resolve) => occupier.listen(EPHEMERAL_PORT, resolve));
    const takenPort = (occupier.address() as AddressInfo).port;
    const mediaServer = mediaServerOf({ preparer, tiler, workDirectory: join(tmpdir(), 'serve-or-exit') });
    await serveOrExit({
      listen: mediaServer.listen,
      port: takenPort,
      report: (message) => reports.push(message),
      setExitCode: (code) => exitCodes.push(code),
    });
    await new Promise<void>((resolve, reject) => occupier.close((error) => (error ? reject(error) : resolve())));
    expect(exitCodes).toEqual([BIND_FAILURE_EXIT_CODE]);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain(EADDRINUSE_CODE);
    expect(reports[0]).not.toContain(STACK_FRAME_MARKER);
  });
});
