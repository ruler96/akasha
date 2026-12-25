import { join } from 'node:path';
import { restoreLegacyRecordSchema } from '@akasha/core';
import { z } from 'zod';
import {
  ExportInputFile,
  jsonLinesOf,
  manifestCountsMatchOf,
  manifestOf,
  recordHeadersOf,
  type ExportManifest,
} from './cutover-rehearse-input';
import type { CommandRunner, Hasher, ScriptFileSystem } from './script-ports';

export type LegacyRecord = z.infer<typeof restoreLegacyRecordSchema>;

type ExecFailure = Error & { stdout: string; stderr: string };

export async function runCommand({
  commandRunner,
  command,
  args,
  directory,
  failure,
}: {
  commandRunner: CommandRunner;
  command: string;
  args: string[];
  directory: string;
  failure: string;
}): Promise<void> {
  await commandRunner.run({ command, args, directory }).catch((error: Error) => {
    const { stdout, stderr } = error as ExecFailure;
    throw new Error(`${failure}: ${error.message}\n${stdout}\n${stderr}`);
  });
}

function recordsFileMatchesManifestOf({
  manifest,
  recordsText,
  hasher,
}: {
  manifest: ExportManifest;
  recordsText: string;
  hasher: Hasher;
}): boolean {
  const entry = manifest.files.find((file) => file.path === ExportInputFile.Records);
  if (entry === undefined) return false;
  const bytes = Buffer.from(recordsText);
  return entry.bytes === bytes.byteLength && entry.sha256 === hasher.sha256Hex({ bytes });
}

export function exportRecordsOf({
  exportPath,
  fileSystem,
  hasher,
}: {
  exportPath: string;
  fileSystem: ScriptFileSystem;
  hasher: Hasher;
}): LegacyRecord[] {
  if (!fileSystem.isDirectory({ path: exportPath }))
    return z.array(restoreLegacyRecordSchema).parse(JSON.parse(fileSystem.readText({ path: exportPath })));
  const recordsText = fileSystem.readText({ path: join(exportPath, ExportInputFile.Records) });
  const manifest = manifestOf({ text: fileSystem.readText({ path: join(exportPath, ExportInputFile.Manifest) }) });
  if (!recordsFileMatchesManifestOf({ manifest, recordsText, hasher })) throw new Error('The export records do not match the manifest');
  if (!manifestCountsMatchOf({ manifest, headers: recordHeadersOf({ text: recordsText }) }))
    throw new Error('The export counts do not match the manifest');
  return z.array(restoreLegacyRecordSchema).parse(jsonLinesOf({ text: recordsText }));
}
