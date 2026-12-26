import { TAG_LINE_END, ToolRefusedError, UNTRUSTED_CLOSING_TAG, UNTRUSTED_NOTICE, UNTRUSTED_OPENING_TAG } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { answerTextOf, toolTextOf } from './tool-answer';

function answeringWith(result: unknown): Response {
  return Response.json({ jsonrpc: '2.0', id: 1, result });
}

describe('answerTextOf', () => {
  it('keeps a plain text', () => {
    expect(answerTextOf({ text: 'plain' })).toBe('plain');
  });

  it('unwraps the untrusted content block', () => {
    const wrapped = `${UNTRUSTED_NOTICE}\n${UNTRUSTED_OPENING_TAG} source="box">${TAG_LINE_END}{"count":3}\n${UNTRUSTED_CLOSING_TAG}`;
    expect(JSON.parse(answerTextOf({ text: wrapped }))).toEqual({ count: 3 });
  });
});

describe('toolTextOf', () => {
  it('returns the first text of the tool answer', async () => {
    expect(await toolTextOf({ response: answeringWith({ content: [{ text: 'first' }, { text: 'second' }] }) })).toBe('first');
  });

  it('refuses a tool answer flagged as an error', async () => {
    await expect(toolTextOf({ response: answeringWith({ isError: true, content: [{ text: 'no such box' }] }) })).rejects.toThrow(
      ToolRefusedError,
    );
  });

  it('refuses a tool answer without content', async () => {
    await expect(toolTextOf({ response: answeringWith({ content: [] }) })).rejects.toThrow();
  });
});
