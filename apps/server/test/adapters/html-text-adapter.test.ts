import { describe, expect, it } from 'vitest';
import { htmlTextOf } from '../../src/adapters/html-text-adapter';

async function textOf({ html }: { html: string }): Promise<string> {
  return htmlTextOf({ bytes: new TextEncoder().encode(html).buffer as ArrayBuffer });
}

describe('html text', () => {
  it('decodes the named entities it knows', async () => {
    expect(await textOf({ html: '<p>Tom &amp; Jerry &lt;3&gt; &quot;ok&quot;</p>' })).toBe('Tom & Jerry <3> "ok"');
  });

  it('keeps a named entity that only looks like a property of Object.prototype as written', async () => {
    expect(await textOf({ html: '<p>&constructor; &__proto__; &hasOwnProperty;</p>' })).toBe('&constructor; &__proto__; &hasOwnProperty;');
  });

  it('decodes a numeric reference to a valid code point', async () => {
    expect(await textOf({ html: '<p>&#65;&#x42;&#x1F600;</p>' })).toBe('AB😀');
  });

  it('keeps a numeric reference above the last code point as written, without throwing', async () => {
    expect(await textOf({ html: '<p>antes &#1114112; depois</p>' })).toBe('antes &#1114112; depois');
  });

  it('keeps a numeric reference to a surrogate as written, without throwing', async () => {
    expect(await textOf({ html: '<p>&#xD800; e &#55296;</p>' })).toBe('&#xD800; e &#55296;');
  });
});
