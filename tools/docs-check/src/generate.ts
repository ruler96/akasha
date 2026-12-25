import { REPOSITORY_ROOT } from './constants';
import { regenerationReportOf, regeneratedDocumentsOf } from './regenerate-documents';

process.stdout.write(regenerationReportOf({ regeneratedFiles: regeneratedDocumentsOf({ directory: REPOSITORY_ROOT }) }));
