import { ExtractionOutcome } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { emailExtractionOf } from '../../src/media-email';
import { extractorOf } from '../../src/index';
import { systemPause } from '../../src/adapters/pause-adapter';
import { TEST_OWNER_LANGUAGE } from '../owners';

const htmlExtractor = extractorOf({ ai: undefined, pause: systemPause, ownerLanguage: TEST_OWNER_LANGUAGE });

function htmlEmailOf({ html }: { html: string }) {
  return htmlPartsEmailOf({ htmls: [html] });
}

function htmlPartsEmailOf({ htmls }: { htmls: string[] }) {
  const parts = htmls.map((html) => {
    const bytes = new TextEncoder().encode(html).buffer as ArrayBuffer;
    return { mime: 'text/html', charset: 'utf-8', filename: null, isAttachment: false, bytes };
  });
  return { headers: {}, parts };
}

describe('email html body text', () => {
  it('keeps the paragraphs of a simple html body', async () => {
    const email = htmlEmailOf({ html: '<html><body><p>Olá, Maria.</p><p>Segue o contrato.</p></body></html>' });
    expect(await emailExtractionOf({ email, htmlExtractor })).toEqual({
      outcome: ExtractionOutcome.Text,
      text: 'Olá, Maria.\nSegue o contrato.',
    });
  });

  it('keeps the text of nested inline and list elements', async () => {
    const email = htmlEmailOf({
      html: '<div><p>Um <b>negrito <i>e itálico</i></b> fim.</p><ul><li>item 1</li><li>item 2</li></ul></div>',
    });
    expect(await emailExtractionOf({ email, htmlExtractor })).toEqual({
      outcome: ExtractionOutcome.Text,
      text: 'Um negrito e itálico fim.\nitem 1\nitem 2',
    });
  });

  it('decodes the entities in the body', async () => {
    const email = htmlEmailOf({ html: '<p>Tom &amp; Jerry &lt;3&gt; &quot;ok&quot; &nbsp;fim&#65;&#x42;</p>' });
    expect(await emailExtractionOf({ email, htmlExtractor })).toEqual({
      outcome: ExtractionOutcome.Text,
      text: 'Tom & Jerry <3> "ok" fimAB',
    });
  });

  it('drops the text of script and style elements', async () => {
    const email = htmlEmailOf({
      html: '<html><head><style>p { color: red; }</style><script>var x = "<p>oculto</p>";</script></head><body><p>visível</p></body></html>',
    });
    expect(await emailExtractionOf({ email, htmlExtractor })).toEqual({ outcome: ExtractionOutcome.Text, text: 'visível' });
  });

  it('treats a whitespace-only html body as no text', async () => {
    const email = htmlEmailOf({ html: '<html><body><p>  </p>\n  </body></html>' });
    expect(await emailExtractionOf({ email, htmlExtractor })).toEqual({ outcome: ExtractionOutcome.NoText });
  });

  it('treats an empty html body as no text', async () => {
    const email = htmlEmailOf({ html: '' });
    expect(await emailExtractionOf({ email, htmlExtractor })).toEqual({ outcome: ExtractionOutcome.NoText });
  });

  it('joins several html parts with a blank line for each part that has no text', async () => {
    const email = htmlPartsEmailOf({ htmls: ['<p>Um</p>', '  ', '', '<p>Dois</p>'] });
    expect(await emailExtractionOf({ email, htmlExtractor })).toEqual({
      outcome: ExtractionOutcome.Text,
      text: 'Um\n\n\nDois',
    });
  });
});
