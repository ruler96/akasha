import type { BrainPort } from './brain-core.types';

export type BrainStub = Pick<
  BrainPort,
  'reachableSlugs' | 'countSources' | 'mediaSha256s' | 'deleteAll' | 'serveMcp' | 'registerMedia' | 'bookmark' | 'armRestore' | 'restart'
>;
