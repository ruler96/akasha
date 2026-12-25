import { describe, expect, it } from 'vitest';
import { ExtractionOutcome, type EmailPart, type ParsedEmail } from '@akasha/core';
import type { HtmlTextPort } from '../src/html-text-port';
import { emailExtractionOf } from '../src/media-email';

const HTML_MIME = 'text/html';
const PLAIN_MIME = 'text/plain';
const INJECTED_TEXT = 'texto injetado';

function bodyPartOf({ mime, text }: { mime: string; text: string }): EmailPart {
  return { mime, charset: 'utf-8', filename: null, isAttachment: false, bytes: new TextEncoder().encode(text).buffer as ArrayBuffer };
}

describe('emailExtractionOf', () => {
  it('extracts an html body through the injected html text port', async () => {
    const htmlCalls: ArrayBuffer[] = [];
    const htmlText: HtmlTextPort = async ({ bytes }) => {
      htmlCalls.push(bytes);
      return INJECTED_TEXT;
    };
    const email: ParsedEmail = { headers: {}, parts: [bodyPartOf({ mime: HTML_MIME, text: '<p>Ola</p>' })] };
    const extracted = await emailExtractionOf({ email, htmlText });
    expect(htmlCalls).toHaveLength(1);
    expect(extracted).toEqual({ outcome: ExtractionOutcome.Text, text: INJECTED_TEXT });
  });

  it('does not call the html text port when the email has a plain text body', async () => {
    const htmlCalls: ArrayBuffer[] = [];
    const htmlText: HtmlTextPort = async ({ bytes }) => {
      htmlCalls.push(bytes);
      return INJECTED_TEXT;
    };
    const email: ParsedEmail = {
      headers: {},
      parts: [bodyPartOf({ mime: PLAIN_MIME, text: 'corpo simples' }), bodyPartOf({ mime: HTML_MIME, text: '<p>Ola</p>' })],
    };
    const extracted = await emailExtractionOf({ email, htmlText });
    expect(htmlCalls).toEqual([]);
    expect(extracted).toEqual({ outcome: ExtractionOutcome.Text, text: 'corpo simples' });
  });
});
