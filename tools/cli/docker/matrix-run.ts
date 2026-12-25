import { writeFileSync } from 'node:fs';
import { MATRIX, NETWORK_NAME, RESULTS_PATH, SUCCESS_STATUS } from './matrix-constants';
import {
  bundleInputs,
  dockerStatus,
  run,
  runImage,
  startRealServer,
  stopRealServer,
  stopSidecar,
  waitForRealServer,
} from './matrix-environment';
import { failuresOf, tableOf } from './matrix-plan';
import type { GroupResult } from './matrix-types';

const FAILURE_EXIT_CODE = 1;

async function runMatrix({ onlyLabel }: { onlyLabel: string | undefined }): Promise<void> {
  const selected = MATRIX.filter((image) => onlyLabel === undefined || image.label === onlyLabel);
  await bundleInputs();
  dockerStatus({ args: ['network', 'rm', NETWORK_NAME] });
  run({ program: 'docker', args: ['network', 'create', '--internal', NETWORK_NAME] });
  const realServer = startRealServer();
  const results: GroupResult[] = [];
  try {
    await waitForRealServer({ realServer });
    for (const image of selected) {
      process.stdout.write(`building and running ${image.label}\n`);
      results.push(...(await runImage({ image, realServer })));
    }
  } finally {
    await stopRealServer({ realServer });
  }
  stopSidecar();
  dockerStatus({ args: ['network', 'rm', NETWORK_NAME] });
  writeFileSync(RESULTS_PATH, `${JSON.stringify(results, null, 2)}\n`);
  process.stdout.write(`\n${tableOf({ results }).join('\n')}\n`);
  const failures = failuresOf({ results });
  if (failures.length > 0) process.stdout.write(`\nFailures:\n${failures.join('\n')}\n`);
  process.exit(failures.length === 0 ? SUCCESS_STATUS : FAILURE_EXIT_CODE);
}

export function runMatrixCommand({ argv }: { argv: string[] }): Promise<void> {
  return runMatrix({ onlyLabel: argv[2] }).catch(failWith);
}

function failWith(error: unknown): void {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(FAILURE_EXIT_CODE);
}
