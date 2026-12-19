// Image files for the upload and drop specs, made with sharp at run time so the repository holds no binaries.
// Each is a flat-colored JPEG with a stripe, the same bytes on every run.
import sharp from 'sharp';
import type { DropFile } from './dnd.js';

export interface ImageSpec {
  name: string;
  width?: number;
  height?: number;
  /** Background color as #rrggbb. */
  color?: string;
}

/** A JPEG of `width` x `height` (default 1280 x 800, larger than the smallest generated size). */
export async function jpeg(spec: ImageSpec): Promise<DropFile> {
  const width = spec.width ?? 1280;
  const height = spec.height ?? 800;
  const stripe = await sharp({ create: { width, height: Math.max(1, Math.round(height / 5)), channels: 3, background: '#f4efe6' } })
    .png()
    .toBuffer();
  const buffer = await sharp({ create: { width, height, channels: 3, background: spec.color ?? '#5b7f6a' } })
    .composite([{ input: stripe, top: Math.round(height / 2), left: 0 }])
    .jpeg({ quality: 80 })
    .toBuffer();
  return { name: spec.name, mimeType: 'image/jpeg', buffer };
}
