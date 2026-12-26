import { type BrainPort } from '../brain-port';

export type BrainStub = Pick<
  BrainPort,
  'reachableSlugs' | 'countSources' | 'mediaSha256s' | 'deleteAll' | 'serveMcp' | 'registerMedia' | 'bookmark' | 'armRestore' | 'restart'
>;
