import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SymlinkPolicy, WriteDisposition } from '../../../libs/core/src/file-system';
import { checkRepository, ratchetEntriesOf } from './rules';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const RATCHET_PATH = join(REPOSITORY_ROOT, 'tools/architecture/architecture-ratchet.json');
const RATCHET_FILE_MODE = 0o644;
const fileSystem = nodeFileSystemOf();

async function writeRatchet({ text }: { text: string }): Promise<void> {
  await fileSystem.writeText({
    path: RATCHET_PATH,
    text,
    mode: RATCHET_FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

await writeRatchet({ text: '[]\n' });
const { unallowed } = await checkRepository({ root: REPOSITORY_ROOT, fileSystem });
await writeRatchet({ text: `${JSON.stringify(ratchetEntriesOf({ violations: unallowed }), null, 2)}\n` });
