import {
  ExtractionOutcome,
  MediaKind,
  PDF_MIME,
  UnsupportedMediaError,
  imageDimensionsOf,
  imageTooSmallReasonOf,
  normalizeChatText,
  pdfBodyTextOf,
  unrecognizedKindOf,
  withProviderBudget,
  type ExtractedText,
  type ExtractionInput,
  type MediaTextExtractor,
  type OwnerLanguagePort,
  type Pause,
} from '@akasha/core';
import {
  MEDIA_HTML_MIMES,
  MEDIA_PROVIDER_BUDGET_MILLISECONDS,
  MEDIA_UNRECOGNIZED_CONTENT_PREFIX,
  MEDIA_UNSUPPORTED_KIND_MESSAGE,
} from './constants';
import { type HtmlTextPort } from './html-text-port';
import { type MediaAiPort, type ProviderBudget } from './media-ai-port';

function textOutcome({ text }: { text: string }): ExtractedText {
  if (text.trim().length === 0) return { outcome: ExtractionOutcome.NoText };
  return { outcome: ExtractionOutcome.Text, text };
}

export function providerBudgetOf({ pause }: { pause: Pause }): ProviderBudget {
  return ({ work }) => withProviderBudget({ work, budgetMilliseconds: MEDIA_PROVIDER_BUDGET_MILLISECONDS, pause });
}

export function plainTextExtractor(): MediaTextExtractor {
  return {
    async extract({ bytes }: ExtractionInput): Promise<ExtractedText> {
      return { outcome: ExtractionOutcome.Text, text: normalizeChatText({ text: new TextDecoder('utf-8').decode(bytes) }) };
    },
  };
}

export function extractorOf({
  ai,
  htmlText,
  ownerLanguage,
  visionPrompt,
}: {
  ai: MediaAiPort;
  htmlText: HtmlTextPort;
  ownerLanguage: OwnerLanguagePort;
  visionPrompt: string;
}): MediaTextExtractor {
  const textExtractor = plainTextExtractor();

  async function documentText({ input }: { input: ExtractionInput }): Promise<ExtractedText> {
    if (MEDIA_HTML_MIMES.includes(input.mime.toLowerCase())) return textOutcome({ text: await htmlText({ bytes: input.bytes }) });
    const markdown = await ai.markdownOf({ name: input.name, mime: input.mime, bytes: input.bytes });
    if (input.mime.toLowerCase() === PDF_MIME) return textOutcome({ text: pdfBodyTextOf({ markdown }) });
    return textOutcome({ text: markdown });
  }

  async function imageText({ input }: { input: ExtractionInput }): Promise<ExtractedText> {
    const unrecognizedKind = unrecognizedKindOf({ bytes: new Uint8Array(input.bytes) });
    if (unrecognizedKind !== null) throw new Error(`${MEDIA_UNRECOGNIZED_CONTENT_PREFIX}${unrecognizedKind}`);
    const tooSmallReason = imageTooSmallReasonOf({ dimensions: imageDimensionsOf({ bytes: new Uint8Array(input.bytes) }) });
    if (tooSmallReason !== null) throw new UnsupportedMediaError(tooSmallReason);
    const answer = await ai.visionTextOf({ mime: input.mime, bytes: input.bytes, prompt: visionPrompt });
    if (answer === null) return { outcome: ExtractionOutcome.NoText };
    return textOutcome({ text: answer });
  }

  async function audioText({ input }: { input: ExtractionInput }): Promise<ExtractedText> {
    const language = (await ownerLanguage.current()).transcription;
    return textOutcome({ text: await ai.transcriptOf({ bytes: input.bytes, language }) });
  }

  return {
    extract(input: ExtractionInput): Promise<ExtractedText> {
      if (input.kind === MediaKind.Text) return textExtractor.extract(input);
      if (input.kind === MediaKind.Document) return documentText({ input });
      if (input.kind === MediaKind.Image) return imageText({ input });
      if (input.kind === MediaKind.Audio) return audioText({ input });
      throw new Error(MEDIA_UNSUPPORTED_KIND_MESSAGE);
    },
  };
}
