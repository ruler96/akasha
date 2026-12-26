import { type ResourceContents } from './types/resources.types';

export type ResourceServer = {
  registerResource: (
    name: string,
    uri: string,
    config: { title: string; description: string; mimeType: string },
    read: () => ResourceContents | Promise<ResourceContents>,
  ) => void;
};
