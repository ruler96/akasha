import { type RoleContext } from './context.types';

export type ResourcesContext = Pick<RoleContext, 'boxRepository' | 'connection' | 'scope'>;

export type ResourceContents = { contents: { uri: string; mimeType: string; text: string }[] };
