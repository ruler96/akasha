import { type RoleContext } from './context.types';

export type ResourcesContext = Pick<RoleContext, 'boxRepository' | 'connection' | 'scope'>;

type ResourceContents = { contents: { uri: string; mimeType: string; text: string }[] };

export type ResourceServer = {
  registerResource: (
    name: string,
    uri: string,
    config: { title: string; description: string; mimeType: string },
    read: () => ResourceContents | Promise<ResourceContents>,
  ) => void;
};
