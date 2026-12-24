import type { BrainStore } from './brain-store';

export type BrainStub = Pick<
  BrainStore,
  'reachableSlugs' | 'countSources' | 'mediaSha256s' | 'deleteAll' | 'serveMcp' | 'registerMedia' | 'bookmark' | 'armRestore' | 'restart'
>;
