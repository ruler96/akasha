import { open } from 'node:fs/promises';
import { MediaMime } from '@akasha/core';
import {
  MEDIA_TYPE_CHECK_REASON_PREFIX,
  MEDIA_TYPE_CHECK_TOOL,
  SIGNATURE_READ_BYTES,
  TRANSPORT_PACKET_BYTES,
  TRANSPORT_PACKETS_CHECKED,
  VIDEO_MIME_PREFIX,
} from '../constants';
import { MediaToolFailedError } from '../media-preparer-port';

enum MediaFamily {
  Png = 'png',
  Gif = 'gif',
  Jpeg = 'jpeg',
  Webp = 'webp',
  Heif = 'heif',
  Tiff = 'tiff',
  Pdf = 'pdf',
  Zip = 'zip',
  Ogg = 'ogg',
  Mpeg = 'mpeg',
  MpegVideo = 'mpeg_video',
  Wave = 'wave',
  IsoBase = 'iso_base',
  Matroska = 'matroska',
  Avi = 'avi',
  Unknown = 'unknown',
}

const PNG_MAGIC = Buffer.from('89504e470d0a1a0a', 'hex');
const GIF87_MAGIC = Buffer.from('GIF87a', 'ascii');
const GIF89_MAGIC = Buffer.from('GIF89a', 'ascii');
const JPEG_MAGIC = Buffer.from('ffd8ff', 'hex');
const PDF_MAGIC = Buffer.from('%PDF-', 'ascii');
const ZIP_MAGIC = Buffer.from('504b0304', 'hex');
const ZIP_EMPTY_MAGIC = Buffer.from('504b0506', 'hex');
const OGG_MAGIC = Buffer.from('OggS', 'ascii');
const TIFF_LITTLE_ENDIAN_MAGIC = Buffer.from('49492a00', 'hex');
const TIFF_BIG_ENDIAN_MAGIC = Buffer.from('4d4d002a', 'hex');
const MATROSKA_MAGIC = Buffer.from('1a45dfa3', 'hex');
const ID3_MAGIC = Buffer.from('ID3', 'ascii');
const MPEG_PROGRAM_PACK_MAGIC = Buffer.from('000001ba', 'hex');
const MPEG_PROGRAM_SEQUENCE_MAGIC = Buffer.from('000001b3', 'hex');
const TRANSPORT_SYNC_BYTE = 0x47;
const MPEG_SYNC_FIRST_BYTE = 0xff;
const MPEG_SYNC_SECOND_MASK = 0xe0;
const RIFF_TAG = 'RIFF';
const FTYP_TAG = 'ftyp';
const TAG_LENGTH = 4;
const RIFF_FORM_OFFSET = 8;
const FTYP_TAG_OFFSET = 4;
const FTYP_BRAND_OFFSET = 8;
const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];
const WEBP_FORM = 'WEBP';
const WAVE_FORM = 'WAVE';
const AVI_FORM = 'AVI ';

const FAMILIES_BY_MIME: Partial<Record<string, MediaFamily[]>> = {
  [MediaMime.Png]: [MediaFamily.Png],
  [MediaMime.Gif]: [MediaFamily.Gif],
  [MediaMime.Jpeg]: [MediaFamily.Jpeg],
  [MediaMime.Webp]: [MediaFamily.Webp],
  [MediaMime.Heic]: [MediaFamily.Heif],
  [MediaMime.Heif]: [MediaFamily.Heif],
  [MediaMime.Tiff]: [MediaFamily.Tiff],
  [MediaMime.Pdf]: [MediaFamily.Pdf],
  [MediaMime.Zip]: [MediaFamily.Zip],
  [MediaMime.Ogg]: [MediaFamily.Ogg],
  [MediaMime.Aac]: [MediaFamily.Mpeg],
  [MediaMime.Opus]: [MediaFamily.Ogg],
  [MediaMime.Mp3]: [MediaFamily.Mpeg],
  [MediaMime.Wav]: [MediaFamily.Wave],
  [MediaMime.Mp4Audio]: [MediaFamily.IsoBase],
};

const VIDEO_FAMILIES: MediaFamily[] = [MediaFamily.IsoBase, MediaFamily.Matroska, MediaFamily.Avi, MediaFamily.MpegVideo];

function startsWithBytes({ header, magic }: { header: Buffer; magic: Buffer }): boolean {
  return header.subarray(0, magic.length).equals(magic);
}

function textAt({ header, start, length }: { header: Buffer; start: number; length: number }): string {
  return header.toString('ascii', start, start + length);
}

function riffFamilyOf({ header }: { header: Buffer }): MediaFamily {
  const form = textAt({ header, start: RIFF_FORM_OFFSET, length: TAG_LENGTH });
  if (form === WEBP_FORM) return MediaFamily.Webp;
  if (form === WAVE_FORM) return MediaFamily.Wave;
  if (form === AVI_FORM) return MediaFamily.Avi;
  return MediaFamily.Unknown;
}

function isoBaseFamilyOf({ header }: { header: Buffer }): MediaFamily {
  const brand = textAt({ header, start: FTYP_BRAND_OFFSET, length: TAG_LENGTH });
  return HEIF_BRANDS.includes(brand) ? MediaFamily.Heif : MediaFamily.IsoBase;
}

function isMpegSync({ header }: { header: Buffer }): boolean {
  if (header.length < 2) return false;
  return header.readUInt8(0) === MPEG_SYNC_FIRST_BYTE && (header.readUInt8(1) & MPEG_SYNC_SECOND_MASK) === MPEG_SYNC_SECOND_MASK;
}

function isTransportStream({ header }: { header: Buffer }): boolean {
  const packetStarts = Array.from({ length: TRANSPORT_PACKETS_CHECKED }, (_, index) => index * TRANSPORT_PACKET_BYTES);
  return packetStarts.every((start) => header.length > start && header.readUInt8(start) === TRANSPORT_SYNC_BYTE);
}

function familyOf({ header }: { header: Buffer }): MediaFamily {
  if (startsWithBytes({ header, magic: PNG_MAGIC })) return MediaFamily.Png;
  if (startsWithBytes({ header, magic: GIF87_MAGIC }) || startsWithBytes({ header, magic: GIF89_MAGIC })) return MediaFamily.Gif;
  if (startsWithBytes({ header, magic: JPEG_MAGIC })) return MediaFamily.Jpeg;
  if (startsWithBytes({ header, magic: PDF_MAGIC })) return MediaFamily.Pdf;
  if (startsWithBytes({ header, magic: OGG_MAGIC })) return MediaFamily.Ogg;
  if (startsWithBytes({ header, magic: ZIP_MAGIC }) || startsWithBytes({ header, magic: ZIP_EMPTY_MAGIC })) return MediaFamily.Zip;
  if (startsWithBytes({ header, magic: TIFF_LITTLE_ENDIAN_MAGIC }) || startsWithBytes({ header, magic: TIFF_BIG_ENDIAN_MAGIC })) {
    return MediaFamily.Tiff;
  }
  if (startsWithBytes({ header, magic: MATROSKA_MAGIC })) return MediaFamily.Matroska;
  if (textAt({ header, start: 0, length: TAG_LENGTH }) === RIFF_TAG) return riffFamilyOf({ header });
  if (textAt({ header, start: FTYP_TAG_OFFSET, length: TAG_LENGTH }) === FTYP_TAG) return isoBaseFamilyOf({ header });
  if (startsWithBytes({ header, magic: ID3_MAGIC }) || isMpegSync({ header })) return MediaFamily.Mpeg;
  if (startsWithBytes({ header, magic: MPEG_PROGRAM_PACK_MAGIC }) || startsWithBytes({ header, magic: MPEG_PROGRAM_SEQUENCE_MAGIC })) {
    return MediaFamily.MpegVideo;
  }
  if (isTransportStream({ header })) return MediaFamily.MpegVideo;
  return MediaFamily.Unknown;
}

function expectedFamiliesOf({ mime }: { mime: string }): MediaFamily[] | null {
  const families = FAMILIES_BY_MIME[mime];
  if (families !== undefined) return families;
  if (mime.startsWith(VIDEO_MIME_PREFIX)) return VIDEO_FAMILIES;
  return null;
}

async function headerOf({ inputPath }: { inputPath: string }): Promise<Buffer> {
  const handle = await open(inputPath, 'r');
  try {
    const buffer = Buffer.alloc(SIGNATURE_READ_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, SIGNATURE_READ_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

// NB ADR 0021: the bytes decide which converter runs; a declared mime whose bytes are another family is refused before any tool reads the file.
export async function assertDeclaredMedia({ inputPath, mime, label }: { inputPath: string; mime: string; label: string }): Promise<void> {
  const expected = expectedFamiliesOf({ mime });
  if (expected === null) return;
  const family = familyOf({ header: await headerOf({ inputPath }) });
  if (expected.includes(family)) return;
  throw new MediaToolFailedError({ tool: MEDIA_TYPE_CHECK_TOOL, label, reason: `${MEDIA_TYPE_CHECK_REASON_PREFIX} ${mime}` });
}
