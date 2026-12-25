import { brainConnectionOf } from '@akasha/client/adapters';
import { outputTemplateOf, OutputTextKey, systemClock, type BrainConnector, type SessionLock } from '@akasha/core';
import { nodeRecordDigest } from './adapters/record-digest-adapter';
import { systemRandom } from './adapters/random-adapter';
import { runCommand } from '@akasha/media-preparer';
import { verifyCostEstimatorOf } from './adapters/verifier-cost-adapter';
import { callbackServerStarterOf } from './callback-server';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';
import { loginCommand, logoutCommand, openProcessSession, processLocaleOrFallback, setupCommand, whoamiCommand } from './account-commands';
import { Command, RETRY_FAILED_FLAG } from './constants';
import {
  nodeEnvironmentOf,
  nodeFetcher,
  nodeHomeDirectoryOf,
  nodeRepeatOf,
  nodePauseOf,
  nodeRetryAdapters,
} from './adapters/node-adapters';
import { oauthClientOf, providerFetcherOf } from '@akasha/client';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { runWithProgress } from './progress';
import { readBoxDefinitions } from './import-boxes';
import { runPlannedImport } from './planned-import';
import { environmentLockOf, keychainServiceOfEnvironment } from './session';
import { createProcessLock } from './adapters/session-lock-adapter';
import { createProcessSessionLog } from './adapters/session-log-adapter';
import { createKeychain } from './keychain';
import { parseCommandLine, runExport } from './export-command';
import { watchCommand } from './watch-run';
import { ImportSourceKind, importReportLines, parseImportCommandLine, planImport, prepareImport, statePathOf } from './import-command';
import { extractionReportLines, extractionRetryLines, runExtractionRetryFailed, runExtractionStatus } from './extraction-command';
import { planRestore, readRestorePreparation, runRestore, type RestoreReport } from './restore-command';
import { moveReportLines, parseMoveCommandLine, runMove } from './move-command';
import { runVerify, parseVerifyCommandLine, verifyReportLines } from './verify-command';
import { isHelpRequest, usageOfCommand } from './usage';
import packageDescriptor from '../package.json';
import { dryRunPrefixOf, writeReportOf } from './report-output';
import { failureOutputOf } from './command-failure';

const connectBrain: BrainConnector = brainConnectionOf;
const clock = systemClock.now;
const random = systemRandom();
const fileSystem = nodeFileSystemOf();
const homeDirectory = nodeHomeDirectoryOf();
const recordDigest = nodeRecordDigest();
const temporaryParent = fileSystem.temporaryParent();
const startCallbackServer = callbackServerStarterOf({ listen: nodeLoopbackListener() });
const environment = nodeEnvironmentOf();
const keychain = createKeychain({
  platform: process.platform,
  runner: runCommand,
  service: keychainServiceOfEnvironment({ environment }),
});
const processLock = createProcessLock({ clock, random, fileSystem, homeDirectory, pause: nodePauseOf(), repeat: nodeRepeatOf() });
const processSessionLog = createProcessSessionLog({ clock, fileSystem, homeDirectory });
const oauthClient = oauthClientOf();
const newProviderFetcher = () => providerFetcherOf({ ...nodeRetryAdapters(), fetcher: nodeFetcher() });
const VERSION_FLAG = '--version';

const FAILURE_EXIT_CODE = 1;

async function announceUsageOf({ command }: { command: string | undefined }): Promise<void> {
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock: processLock,
    attempts: processSessionLog,
    newProviderFetcher,
    oauthClient,
  });
  process.stdout.write(`${usageOfCommand({ command, locale })}\n`);
}

function announceVersion(): void {
  process.stdout.write(`${packageDescriptor.version}\n`);
}

function restoreReportLines({ report, locale }: { report: RestoreReport; locale: string }): string[] {
  const prefix = dryRunPrefixOf({ dryRun: report.dryRun, locale });
  return [
    outputTemplateOf({
      key: OutputTextKey.RestoreSummary,
      locale,
      values: {
        prefix,
        records: report.records,
        batches: report.batches,
        alreadyDone: report.alreadyDone,
        mediaToUpload: report.mediaToUpload,
      },
    }).text,
    ...(report.mediaMissing === 0
      ? []
      : [outputTemplateOf({ key: OutputTextKey.RestoreMediaMissing, locale, values: { mediaMissing: report.mediaMissing } }).text]),
    ...(report.dryRun
      ? []
      : [outputTemplateOf({ key: OutputTextKey.RestoreRestored, locale, values: { restored: report.restored } }).text]),
  ];
}

async function restoreCommand({ directory, dryRun }: { directory: string; dryRun: boolean }): Promise<void> {
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock: processLock,
    attempts: processSessionLog,
    newProviderFetcher,
    oauthClient,
  });
  const finished = await runWithProgress({
    locale,
    clock,
    repeat: nodeRepeatOf(),
    label: Command.Import,
    run: async (progress) => {
      const preparation = await readRestorePreparation({ directory, digest: recordDigest, fileSystem });
      const statePath = statePathOf({ kind: ImportSourceKind.Export, path: directory });
      const planned = await planRestore({ preparation, statePath, dryRun, fileSystem });
      if (dryRun) return planned.report;
      return runRestore({
        ...(await openProcessSession({
          clock,
          random,
          environment,
          keychain,
          fileSystem,
          homeDirectory,
          connectBrain,
          lock: processLock,
          attempts: processSessionLog,
          newProviderFetcher,
          oauthClient,
          locale,
        })),
        preparation,
        state: planned.state,
        report: planned.report,
        statePath,
        progress,
        fileSystem,
        lock: environmentLockOf({ environment, processLock }),
      });
    },
  });
  writeReportOf({ lines: restoreReportLines({ report: finished, locale }), locale });
}

async function exportCommand({ argv }: { argv: string[] }): Promise<void> {
  const { arguments: exportArguments } = parseCommandLine({ argv });
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock: processLock,
    attempts: processSessionLog,
    newProviderFetcher,
    oauthClient,
  });
  const manifest = await runWithProgress({
    locale,
    clock,
    repeat: nodeRepeatOf(),
    label: Command.Export,
    run: async (progress) =>
      runExport({
        ...(await openProcessSession({
          clock,
          random,
          environment,
          keychain,
          fileSystem,
          homeDirectory,
          connectBrain,
          lock: processLock,
          attempts: processSessionLog,
          newProviderFetcher,
          oauthClient,
          locale,
        })),
        ...exportArguments,
        progress,
        fileSystem,
        digest: recordDigest,
      }),
  });
  writeReportOf({
    lines: [
      outputTemplateOf({
        key: OutputTextKey.ExportDone,
        locale,
        values: { files: manifest.files.length, directory: exportArguments.directory },
      }).text,
    ],
    locale,
  });
}

async function importCommand({ argv }: { argv: string[] }): Promise<void> {
  const { arguments: importArguments } = parseImportCommandLine({ argv });
  const { kind, path, dryRun, maxVerifyUsd, boxesPath, floorPolicy, prepareLocally } = importArguments;
  if (kind === ImportSourceKind.Export) return restoreCommand({ directory: path, dryRun });
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock: processLock,
    attempts: processSessionLog,
    newProviderFetcher,
    oauthClient,
  });
  const report = await runWithProgress({
    locale,
    clock,
    repeat: nodeRepeatOf(),
    label: Command.Import,
    run: async (progress) => {
      const preparation = await prepareImport({ path, fileSystem, digest: recordDigest });
      const statePath = statePathOf({ kind, path });
      const plan = await planImport({ estimateCostUsd: verifyCostEstimatorOf(), preparation, statePath, dryRun, maxVerifyUsd, fileSystem });
      const boxes = boxesPath === null ? [] : await readBoxDefinitions({ path: boxesPath, fileSystem });
      return dryRun
        ? plan.report
        : runPlannedImport({
            preparation,
            plan,
            statePath,
            boxes,
            floorPolicy,
            prepareLocally,
            progress,
            locale,
            clock,
            environment,
            platform: process.platform,
            random,
            keychain,
            fileSystem,
            homeDirectory,
            connectBrain,
            lock: processLock,
            attempts: processSessionLog,
            newProviderFetcher,
            oauthClient,
            temporaryParent,
          });
    },
  });
  writeReportOf({ lines: importReportLines({ report, locale }), locale });
  if (report.failures.length > 0) process.exit(FAILURE_EXIT_CODE);
}

async function extractionCommand({ argv }: { argv: string[] }): Promise<void> {
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock: processLock,
    attempts: processSessionLog,
    newProviderFetcher,
    oauthClient,
  });
  if (argv.includes(RETRY_FAILED_FLAG)) {
    const { retried } = await runWithProgress({
      locale,
      clock,
      repeat: nodeRepeatOf(),
      label: Command.Extraction,
      run: async (progress) =>
        runExtractionRetryFailed({
          ...(await openProcessSession({
            clock,
            random,
            environment,
            keychain,
            fileSystem,
            homeDirectory,
            connectBrain,
            lock: processLock,
            attempts: processSessionLog,
            newProviderFetcher,
            oauthClient,
            locale,
          })),
          progress,
        }),
    });
    writeReportOf({ lines: extractionRetryLines({ retried, locale }), locale });
    return;
  }
  const report = await runWithProgress({
    locale,
    clock,
    repeat: nodeRepeatOf(),
    label: Command.Extraction,
    run: async (progress) =>
      runExtractionStatus({
        ...(await openProcessSession({
          clock,
          random,
          environment,
          keychain,
          fileSystem,
          homeDirectory,
          connectBrain,
          lock: processLock,
          attempts: processSessionLog,
          newProviderFetcher,
          oauthClient,
          locale,
        })),
        progress,
      }),
  });
  writeReportOf({ lines: extractionReportLines({ report, locale }), locale });
}

async function verifyCommand({ argv }: { argv: string[] }): Promise<void> {
  const { boxSlug, dryRun, includeUnrecorded } = parseVerifyCommandLine({ argv });
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock: processLock,
    attempts: processSessionLog,
    newProviderFetcher,
    oauthClient,
  });
  const report = await runWithProgress({
    locale,
    clock,
    repeat: nodeRepeatOf(),
    label: Command.Verify,
    run: async (progress) =>
      runVerify({
        ...(await openProcessSession({
          clock,
          random,
          environment,
          keychain,
          fileSystem,
          homeDirectory,
          connectBrain,
          lock: processLock,
          attempts: processSessionLog,
          newProviderFetcher,
          oauthClient,
          locale,
        })),
        boxSlug,
        dryRun,
        includeUnrecorded,
        progress,
        pause: nodePauseOf(),
      }),
  });
  writeReportOf({ lines: verifyReportLines({ report, dryRun, locale }), locale });
}

async function moveCommand({ argv }: { argv: string[] }): Promise<void> {
  const { toBox, sourceIds, externalReferences } = parseMoveCommandLine({ argv });
  const { locale } = await processLocaleOrFallback({
    clock,
    random,
    environment,
    keychain,
    fileSystem,
    homeDirectory,
    connectBrain,
    lock: processLock,
    attempts: processSessionLog,
    newProviderFetcher,
    oauthClient,
  });
  const report = await runWithProgress({
    locale,
    clock,
    repeat: nodeRepeatOf(),
    label: Command.Move,
    run: async (progress) =>
      runMove({
        ...(await openProcessSession({
          clock,
          random,
          environment,
          keychain,
          fileSystem,
          homeDirectory,
          connectBrain,
          lock: processLock,
          attempts: processSessionLog,
          newProviderFetcher,
          oauthClient,
          locale,
        })),
        toBox,
        sourceIds,
        externalReferences,
        progress,
      }),
  });
  writeReportOf({ lines: moveReportLines({ report, locale }), locale });
  if (report.failures.length > 0) process.exit(FAILURE_EXIT_CODE);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const [command] = argv;
  if (isHelpRequest({ argv })) return announceUsageOf({ command });
  if (command === VERSION_FLAG) return announceVersion();
  if (command === Command.Import) return importCommand({ argv });
  if (command === Command.Verify) return verifyCommand({ argv });
  if (command === Command.Extraction) return extractionCommand({ argv });
  if (command === Command.Move) return moveCommand({ argv });
  if (command === Command.Watch)
    return watchCommand({
      argv,
      estimateCostUsd: verifyCostEstimatorOf(),
      clock,
      environment,
      platform: process.platform,
      random,
      keychain,
      fileSystem,
      digest: recordDigest,
      homeDirectory,
      connectBrain,
      lock: processLock,
      attempts: processSessionLog,
      newProviderFetcher,
      oauthClient,
      temporaryParent,
      pause: nodePauseOf(),
    });
  if (command === Command.Login)
    return loginCommand({
      argv,
      clock,
      random,
      environment,
      keychain,
      fileSystem,
      homeDirectory,
      connectBrain,
      lock: processLock,
      attempts: processSessionLog,
      newProviderFetcher,
      oauthClient,
      startCallback: startCallbackServer,
      digest: recordDigest,
    });
  if (command === Command.Logout)
    return logoutCommand({
      clock,
      random,
      environment,
      keychain,
      fileSystem,
      homeDirectory,
      connectBrain,
      lock: processLock,
      attempts: processSessionLog,
      newProviderFetcher,
      oauthClient,
    });
  if (command === Command.Whoami)
    return whoamiCommand({
      argv,
      clock,
      random,
      environment,
      keychain,
      fileSystem,
      homeDirectory,
      connectBrain,
      lock: processLock,
      attempts: processSessionLog,
      newProviderFetcher,
      oauthClient,
    });
  if (command === Command.Setup)
    return setupCommand({
      argv,
      clock,
      random,
      environment,
      keychain,
      fileSystem,
      homeDirectory,
      connectBrain,
      lock: processLock,
      attempts: processSessionLog,
      newProviderFetcher,
      oauthClient,
      startCallback: startCallbackServer,
      digest: recordDigest,
    });
  return exportCommand({ argv });
}

main().catch(async (error: unknown) => {
  process.stderr.write(
    `${await failureOutputOf({ error, userLocaleOf: () => processLocaleOrFallback({ clock, random, environment, keychain, fileSystem, homeDirectory, connectBrain, lock: processLock, attempts: processSessionLog, newProviderFetcher, oauthClient }) })}\n`,
  );
  process.exit(FAILURE_EXIT_CODE);
});
