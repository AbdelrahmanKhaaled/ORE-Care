import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { UploadedImage, UploadsOptions } from './uploads.types.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const UPLOADS_ROUTE = '/uploads';

interface ImageType {
  mimeType: string;
  extension: string;
}

const ascii = (buffer: Buffer, start: number, end: number) => buffer.subarray(start, end).toString('latin1');

/**
 * Detects the format from the file signature, never from the name or the client's Content-Type.
 * SVG is not accepted: it is a script-capable document, not a raster image.
 */
export function detectImageType(buffer: Buffer): ImageType | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mimeType: 'image/jpeg', extension: 'jpg' };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  const gif = ascii(buffer, 0, 6);
  if (gif === 'GIF87a' || gif === 'GIF89a') return { mimeType: 'image/gif', extension: 'gif' };
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 12) === 'WEBP') return { mimeType: 'image/webp', extension: 'webp' };
  if (ascii(buffer, 4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(buffer, 8, 12))) {
    return { mimeType: 'image/avif', extension: 'avif' };
  }
  return null;
}

export class UploadsService {
  private readonly directory: string;
  private readonly publicBaseUrl: string | undefined;

  constructor(options: UploadsOptions) {
    this.directory = path.resolve(options.directory);
    this.publicBaseUrl = options.publicBaseUrl?.replace(/\/+$/, '');
  }

  /** `requestOrigin` builds the public URL when no `PUBLIC_BASE_URL` is configured. */
  async saveImage(file: { buffer: Buffer; size: number }, requestOrigin: string, now = new Date()): Promise<UploadedImage> {
    const type = detectImageType(file.buffer);
    if (!type) {
      throw AppError.validation(
        [{ location: 'body', path: 'file', message: 'Upload a JPG, PNG, WebP, GIF or AVIF image' }],
        'Unsupported image format',
      );
    }

    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const fileName = `${generateUuidV7()}.${type.extension}`;
    const folder = path.join(this.directory, 'images', year, month);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, fileName), file.buffer, { flag: 'wx' });

    const relativePath = `images/${year}/${month}/${fileName}`;
    return {
      url: `${this.publicBaseUrl ?? requestOrigin}${UPLOADS_ROUTE}/${relativePath}`,
      path: relativePath,
      mimeType: type.mimeType,
      size: file.size,
    };
  }
}
