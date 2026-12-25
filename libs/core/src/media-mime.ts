export enum MediaMime {
  Mp3 = 'audio/mpeg',
  Png = 'image/png',
  Gif = 'image/gif',
  Jpeg = 'image/jpeg',
  Pdf = 'application/pdf',
  Heic = 'image/heic',
  Heif = 'image/heif',
  Tiff = 'image/tiff',
  Webp = 'image/webp',
  Wav = 'audio/wav',
  Mp4Audio = 'audio/mp4',
  Text = 'text/plain',
  Zip = 'application/zip',
  Ogg = 'audio/ogg',
  Aac = 'audio/aac',
  Opus = 'audio/opus',
  Quicktime = 'video/quicktime',
  Mp4Video = 'video/mp4',
}

const MEDIA_MIMES_BY_EXTENSION: Partial<Record<string, MediaMime>> = {
  '.txt': MediaMime.Text,
  '.jpg': MediaMime.Jpeg,
  '.jpeg': MediaMime.Jpeg,
  '.png': MediaMime.Png,
  '.webp': MediaMime.Webp,
  '.heic': MediaMime.Heic,
  '.heif': MediaMime.Heif,
  '.tif': MediaMime.Tiff,
  '.tiff': MediaMime.Tiff,
  '.pdf': MediaMime.Pdf,
  '.mp3': MediaMime.Mp3,
  '.wav': MediaMime.Wav,
  '.m4a': MediaMime.Mp4Audio,
  '.opus': MediaMime.Opus,
  '.ogg': MediaMime.Ogg,
  '.mp4': MediaMime.Mp4Video,
  '.mov': MediaMime.Quicktime,
};

export function mediaMimeOf({ extension }: { extension: string }): MediaMime | null {
  const mime = MEDIA_MIMES_BY_EXTENSION[extension.toLowerCase()];
  return mime === undefined ? null : mime;
}
