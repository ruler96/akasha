import { unavailablePreparationOf } from '../../src/media-preparation-requests';
import type { MediaPreparationPort } from '../../src/media-preparation-port';

export function testUnavailablePreparationOf(): MediaPreparationPort {
  return unavailablePreparationOf();
}
