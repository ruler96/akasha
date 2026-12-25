export type TimingSafeSubtleCrypto = SubtleCrypto & { timingSafeEqual(left: BufferSource, right: BufferSource): boolean };
