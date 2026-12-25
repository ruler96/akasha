import { AuthenticationExpiredError, protocolBodyOf, type ProtocolAnswerReader } from '@akasha/core';

const HTTP_UNAUTHORIZED_STATUS = 401;

export const fakeAnswerReader: ProtocolAnswerReader = async ({ response }) => {
  if (response.status === HTTP_UNAUTHORIZED_STATUS) throw new AuthenticationExpiredError();
  const text = await response.text();
  if (!response.ok) throw new Error(`Server answered ${response.status}`);
  return protocolBodyOf({ text, contentType: response.headers.get('content-type') });
};
