import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkRepository, ratchetEntriesOf } from './rules';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const RATCHET_PATH = join(REPOSITORY_ROOT, 'tools/architecture/architecture-ratchet.json');

writeFileSync(RATCHET_PATH, '[]\n');
const { unallowed } = checkRepository({ root: REPOSITORY_ROOT });
writeFileSync(RATCHET_PATH, `${JSON.stringify(ratchetEntriesOf({ violations: unallowed }), null, 2)}\n`);
