import { protocolAnswerOf } from '@akasha/client';
import type { ProtocolAnswerReader } from '@akasha/core';

export function mcpAnswerReaderOf(): ProtocolAnswerReader {
  return protocolAnswerOf;
}
