import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { REPOSITORY_ROOT } from './constants';
import { regenerationReportOf, regeneratedDocumentsOf } from './regenerate-documents';

const regeneratedFiles = await regeneratedDocumentsOf({ fileSystem: nodeFileSystemOf(), directory: REPOSITORY_ROOT });
process.stdout.write(regenerationReportOf({ regeneratedFiles }));
