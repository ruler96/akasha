import { describe, expect, it } from 'vitest';
import { NOT_JSON_MESSAGE } from '@akasha/core';
import { protocolBodyOf } from './protocol-body';

const JSON_TYPE = 'application/json';
const EVENT_STREAM = 'text/event-stream';

describe('reading a protocol body', () => {
  it('parses a JSON body', () => {
    expect(protocolBodyOf({ text: '{"result":1}', contentType: JSON_TYPE })).toEqual({ result: 1 });
  });

  it('parses a JSON body that has no content type', () => {
    expect(protocolBodyOf({ text: '{"result":1}', contentType: null })).toEqual({ result: 1 });
  });

  it('parses the data line of an event stream', () => {
    expect(protocolBodyOf({ text: 'event: message\ndata: {"result":2}\n\n', contentType: EVENT_STREAM })).toEqual({ result: 2 });
  });

  it('throws when an event stream has no data line', () => {
    expect(() => protocolBodyOf({ text: 'event: message\n', contentType: EVENT_STREAM })).toThrow('without data');
  });

  it('throws the not-JSON message for a body that is not JSON', () => {
    expect(() => protocolBodyOf({ text: '<html></html>', contentType: JSON_TYPE })).toThrow(NOT_JSON_MESSAGE);
  });
});
