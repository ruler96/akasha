import { DEFAULT_LOCALE, OutputTextKey, PORTUGUESE_LOCALE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { CommandFailure, errorTextOf } from './command-failure';
import type { FailureValues } from './types/command-failure.types';
import { ImportPlanFailure } from './import-plan';
import { EntityNotInExportError } from './markdown';

const PLACEHOLDER_PATTERN = /\{\w+\}/;

const FAILURE_CASES: [OutputTextKey, FailureValues][] = [
  [OutputTextKey.UsageOverview, {}],
  [OutputTextKey.UsageExport, {}],
  [OutputTextKey.UsageImport, {}],
  [OutputTextKey.UsageExtraction, {}],
  [OutputTextKey.UsageMove, {}],
  [OutputTextKey.UsageWatch, {}],
  [OutputTextKey.UsageVerify, {}],
  [OutputTextKey.UsageLogin, {}],
  [OutputTextKey.UsageLogout, {}],
  [OutputTextKey.UsageWhoami, {}],
  [OutputTextKey.UsageSetup, {}],
  [OutputTextKey.PartialExportUnreadable, {}],
  [OutputTextKey.ExportTotalsMissing, {}],
  [OutputTextKey.ExportFormatMissing, {}],
  [OutputTextKey.ExportExcessRecords, { kinds: 'box, fact' }],
  [OutputTextKey.ExportIncomplete, { received: 3, announced: 5 }],
  [OutputTextKey.RestoreRefused, { reason: 'the batch is missing' }],
  [OutputTextKey.ExportDirectoryNotEmpty, { directory: '/tmp/out' }],
  [OutputTextKey.ExportBoxMissing, { id: 7 }],
  [OutputTextKey.ExportEntityMissing, { id: 7 }],
  [OutputTextKey.ImportCostAboveCap, { cost: '1.2500', cap: 1 }],
  [OutputTextKey.ImportPlanTextAndPath, {}],
  [OutputTextKey.ImportPlanTextOrPath, {}],
  [OutputTextKey.FileEmpty, { path: 'notes.txt' }],
  [OutputTextKey.FileTooLarge, { path: 'notes.txt', bytes: 10 }],
  [OutputTextKey.FileNotUtf8, { path: 'notes.txt' }],
  [OutputTextKey.MediaNotOnDisk, { sha256: 'abc' }],
  [OutputTextKey.MediaArrivedEmpty, { sha256: 'abc' }],
  [OutputTextKey.MediaArrivedAltered, { sha256: 'abc' }],
  [OutputTextKey.EnvironmentVariableNotSet, { variable: 'AKASHA_TOKEN' }],
  [OutputTextKey.SessionLostResponse, {}],
  [OutputTextKey.SessionLockLost, {}],
  [OutputTextKey.NoHomeDirectory, {}],
  [OutputTextKey.SessionLockBusy, {}],
  [OutputTextKey.SessionEnded, {}],
  [OutputTextKey.NotSignedIn, {}],
  [OutputTextKey.KeychainUnavailable, {}],
  [OutputTextKey.BrowserOpenFailed, {}],
  [OutputTextKey.KeychainReadFailed, { status: 1 }],
  [OutputTextKey.KeychainWriteFailed, { status: 1 }],
  [OutputTextKey.KeychainDeleteFailed, { status: 1 }],
  [OutputTextKey.SetupCommandFailed, { command: 'claude plugin list', status: 2 }],
  [OutputTextKey.SignInRefused, { reason: 'access_denied' }],
  [OutputTextKey.SignInTimedOut, {}],
  [OutputTextKey.LaunchctlBootoutFailed, { stderr: 'denied' }],
  [OutputTextKey.LaunchctlBootstrapFailed, { stderr: 'denied', domain: 'gui/501', path: '/tmp/agent.plist' }],
  [OutputTextKey.WatchAlreadyWatched, { folder: '/tmp/receipts', box: 'home' }],
  [OutputTextKey.WatchScriptPathMissing, {}],
  [OutputTextKey.WatchUserIdMissing, {}],
  [OutputTextKey.WatchFileNotIdentified, { sha256: 'abc' }],
];

describe('command failures in the catalogue', () => {
  it.each(FAILURE_CASES)('renders %s in English and in pt-BR, with every value filled', (key, values) => {
    const failure = new CommandFailure({ key, values });
    const english = failure.textOf({ locale: DEFAULT_LOCALE });
    const portuguese = failure.textOf({ locale: PORTUGUESE_LOCALE });
    expect(english).not.toMatch(PLACEHOLDER_PATTERN);
    expect(portuguese).not.toMatch(PLACEHOLDER_PATTERN);
    expect(portuguese).not.toBe(english);
    expect(failure.message).toBe(english);
    expect(failure.key).toBe(key);
    expect(failure.values).toEqual(values);
  });

  it('renders a failure in the locale of the person and keeps the message of any other error', () => {
    const failure = new CommandFailure({ key: OutputTextKey.NotSignedIn, values: {} });
    expect(errorTextOf({ error: failure, locale: DEFAULT_LOCALE })).toBe(
      'Not signed in: run `akasha login`, or set AKASHA_URL and AKASHA_TOKEN',
    );
    expect(errorTextOf({ error: failure, locale: PORTUGUESE_LOCALE })).toBe(
      'Você não está conectado: rode `akasha login`, ou defina AKASHA_URL e AKASHA_TOKEN',
    );
    expect(errorTextOf({ error: new Error('boom'), locale: PORTUGUESE_LOCALE })).toBe('boom');
    expect(errorTextOf({ error: new EntityNotInExportError({ entityId: 7 }), locale: DEFAULT_LOCALE })).toBe(
      'Entity 7 is not in the export',
    );
    expect(errorTextOf({ error: new EntityNotInExportError({ entityId: 7 }), locale: PORTUGUESE_LOCALE })).toBe(
      'A entidade 7 não está na exportação',
    );
    expect(errorTextOf({ error: 'plain', locale: PORTUGUESE_LOCALE })).toBe('plain');
  });

  it('renders every problem of an import plan on its own line, in the locale of the person', () => {
    const failure = new ImportPlanFailure({
      problems: [
        { lineNumber: 2, reason: new CommandFailure({ key: OutputTextKey.ImportPlanTextOrPath, values: {} }) },
        { lineNumber: 3, reason: 'originalDate: Invalid input' },
      ],
    });
    expect(failure.textOf({ locale: DEFAULT_LOCALE })).toBe('Plan line 2: give text or path\nPlan line 3: originalDate: Invalid input');
    expect(failure.textOf({ locale: PORTUGUESE_LOCALE })).toBe(
      'Linha 2 do plano: informe text ou path\nLinha 3 do plano: originalDate: Invalid input',
    );
    expect(failure.message).toBe(failure.textOf({ locale: DEFAULT_LOCALE }));
  });
});
