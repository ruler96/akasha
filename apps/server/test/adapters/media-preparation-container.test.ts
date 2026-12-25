import { describe, expect, it } from 'vitest';
import { systemPreparationContainerOf } from '../../src/adapters/durable-media-preparation-container';
import { MEDIA_PREPARATION_CONTAINER_IMAGE_NAME, MEDIA_PREPARATION_INSTANCE_SIZE } from '../../src/constants';

const IMAGE = 'registry.example/media-preparation:test';

type StartOptions = { image: string; instance: string; enableInternet: boolean };

function containerWithImages({ images }: { images: Record<string, string> }) {
  const starts: StartOptions[] = [];
  const container = {
    images,
    start: (options: StartOptions) => {
      starts.push(options);
    },
  };
  return { starts, container: container as unknown as Container };
}

describe('media preparation container start', () => {
  it('starts the replacement image at the instance size, without internet access', () => {
    const { starts, container } = containerWithImages({ images: { [MEDIA_PREPARATION_CONTAINER_IMAGE_NAME]: IMAGE } });
    systemPreparationContainerOf({ container }).start();
    expect(starts).toEqual([{ image: IMAGE, instance: MEDIA_PREPARATION_INSTANCE_SIZE, enableInternet: false }]);
  });

  it('refuses to start when the replacement image is not declared', () => {
    const { starts, container } = containerWithImages({ images: {} });
    expect(() => systemPreparationContainerOf({ container }).start()).toThrow();
    expect(starts).toEqual([]);
  });
});
