import { EnvironmentVariable } from '@akasha/client';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { describe, expect, it } from 'vitest';
import { openGateway } from './environment';

const FAKE_FETCHER = () => Promise.reject(new Error('not called while opening the gateway'));
const FIXED_CLOCK = () => 0;
const ORIGIN_URL = 'https://brain.example.test/mcp?trace=1';

const fileSystem = nodeFileSystemOf();

describe('openGateway', () => {
  it('refuses to open without the server URL', () => {
    expect(() =>
      openGateway({
        environment: { [EnvironmentVariable.Token]: 'token' },
        sessionPath: null,
        fileSystem,
        fetcher: FAKE_FETCHER,
        clock: FIXED_CLOCK,
      }),
    ).toThrow(`${EnvironmentVariable.Url} is not set`);
  });

  it('refuses a static token session without the token', () => {
    expect(() =>
      openGateway({
        environment: { [EnvironmentVariable.Url]: ORIGIN_URL },
        sessionPath: null,
        fileSystem,
        fetcher: FAKE_FETCHER,
        clock: FIXED_CLOCK,
      }),
    ).toThrow(`${EnvironmentVariable.Token} is not set`);
  });

  it('opens with a session file and needs no static token', () => {
    expect(() =>
      openGateway({
        environment: { [EnvironmentVariable.Url]: ORIGIN_URL },
        sessionPath: '/tmp/session.json',
        fileSystem,
        fetcher: FAKE_FETCHER,
        clock: FIXED_CLOCK,
      }),
    ).not.toThrow();
  });
});
