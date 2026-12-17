import { parseCommandLine, runExport } from './export-command';
import { sessionFromEnvironment } from './session';

async function main(): Promise<void> {
  const { arguments: exportArguments } = parseCommandLine({ argv: process.argv.slice(2) });
  const session = sessionFromEnvironment({ environment: process.env });
  const manifest = await runExport({ session, fetcher: fetch, ...exportArguments });
  process.stdout.write(`Exported ${manifest.files.length} files to ${exportArguments.directory}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
