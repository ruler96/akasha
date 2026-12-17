import { z } from 'zod';
import { BOX_SLUG_MAX_LENGTH, BOX_SLUG_PATTERN, MEDIA_SHA256_PATTERN } from './constants';

export const boxSlugSchema = z.string().min(1).max(BOX_SLUG_MAX_LENGTH).regex(BOX_SLUG_PATTERN);

export const mediaSha256Schema = z.string().regex(MEDIA_SHA256_PATTERN);
