import { type BrainCore } from './brain-core';

export type BrainPort = Pick<
  BrainCore,
  | 'reachableSlugs'
  | 'bookmark'
  | 'armRestore'
  | 'restart'
  | 'deleteAll'
  | 'countSources'
  | 'mediaSha256s'
  | 'registerMedia'
  | 'scheduleMediaExtraction'
  | 'runMediaExtractionSlice'
  | 'runEdgeExtractionSlice'
  | 'scheduleSourceVectors'
  | 'alarm'
  | 'serveMcp'
>;
