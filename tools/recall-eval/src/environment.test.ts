import { EnvironmentVariable } from '@akasha/client';
import type { Environment } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { describe, expect, it } from 'vitest';
import { openGateway } from './environment';
import { oauthClientOf } from './recall-adapters';
import { fakeAnswerReader } from '../test/fakes/fake-answer-reader';

const FAKE_FETCHER = () => Promise.reject(new Error('not called while opening the gateway'));
const FIXED_CLOCK = () => 0;
const ORIGIN_URL = 'https://brain.example.test/mcp?trace=1';

function fakeEnvironmentOf({ values }: { values: Record<string, string> }): Environment {
  return {
    valueOf: ({ name }) => {
      const value = values[name];
      if (value === undefined) return null;
      return value;
    },
  };
}

const fileSystem = nodeFileSystemOf();

describe('openGateway', () => {
  it('refuses to open without the server URL', () => {
    expect(() =>
      openGateway({
        environment: fakeEnvironmentOf({ values: { [EnvironmentVariable.Token]: 'token' } }),
        sessionPath: null,
        fileSystem,
        fetcher: FAKE_FETCHER,
        clock: FIXED_CLOCK,
        readAnswer: fakeAnswerReader,
        oauthClient: oauthClientOf(),
      }),
    ).toThrow(`${EnvironmentVariable.Url} is not set`);
  });

  it('refuses a static token session without the token', () => {
    expect(() =>
      openGateway({
        environment: fakeEnvironmentOf({ values: { [EnvironmentVariable.Url]: ORIGIN_URL } }),
        sessionPath: null,
        fileSystem,
        fetcher: FAKE_FETCHER,
        clock: FIXED_CLOCK,
        readAnswer: fakeAnswerReader,
        oauthClient: oauthClientOf(),
      }),
    ).toThrow(`${EnvironmentVariable.Token} is not set`);
  });

  it('opens with a session file and needs no static token', () => {
    expect(() =>
      openGateway({
        environment: fakeEnvironmentOf({ values: { [EnvironmentVariable.Url]: ORIGIN_URL } }),
        sessionPath: '/tmp/session.json',
        fileSystem,
        fetcher: FAKE_FETCHER,
        clock: FIXED_CLOCK,
        readAnswer: fakeAnswerReader,
        oauthClient: oauthClientOf(),
      }),
    ).not.toThrow();
  });
});
