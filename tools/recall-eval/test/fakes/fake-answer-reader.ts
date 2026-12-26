import { protocolBodyOf } from '@akasha/adapter-support';
import { AuthenticationExpiredError, type ProtocolAnswerReader, HTTP_UNAUTHORIZED_STATUS_CODE } from '@akasha/core';

export const fakeAnswerReader: ProtocolAnswerReader = async ({ response }) => {
  if (response.status === HTTP_UNAUTHORIZED_STATUS_CODE) throw new AuthenticationExpiredError();
  const text = await response.text();
  if (!response.ok) throw new Error(`Server answered ${response.status}`);
  return protocolBodyOf({ text, contentType: response.headers.get('content-type') });
};
