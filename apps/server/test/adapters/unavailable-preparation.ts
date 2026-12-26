import { unavailablePreparationOf } from '../../src/adapters/media-preparation-adapter';
import type { MediaPreparationPort } from '../../src/media-preparation-port';

export function testUnavailablePreparationOf(): MediaPreparationPort {
  return unavailablePreparationOf();
}
