import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { env } from '../config/env';
import { ApiError } from '../utils/ApiError';
import { safeFetchImage } from '../utils/safeFetch';
import { randomId } from '../utils/text';

export const UPLOAD_FOLDERS = ['people', 'results', 'looks', 'dresses', 'layers', 'catalog'] as const;
export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];

export async function ensureUploadDirs(): Promise<void> {
  await Promise.all(UPLOAD_FOLDERS.map((f) => fs.mkdir(path.join(env.paths.uploadDir, f), { recursive: true })));
}

/** Maps a public /uploads/... URL back to a file path, refusing anything outside the upload folder. */
export function uploadPathFromUrl(url: string): string | null {
  if (!url.startsWith('/uploads/')) return null;
  const relative = decodeURIComponent(url.slice('/uploads/'.length).split('?')[0]);
  const resolved = path.resolve(env.paths.uploadDir, relative);
  const root = path.resolve(env.paths.uploadDir) + path.sep;
  return resolved.startsWith(root) ? resolved : null;
}

export async function writeUpload(folder: UploadFolder, fileName: string, data: Buffer): Promise<string> {
  const dir = path.join(env.paths.uploadDir, folder);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, fileName), data);
  return `/uploads/${folder}/${fileName}`;
}

export interface SavedImage {
  url: string;
  width: number;
  height: number;
}

/** Re-encodes any image as JPEG (EXIF orientation applied, metadata stripped). */
export async function saveJpeg(
  input: Buffer,
  folder: UploadFolder,
  opts: { maxWidth?: number; maxHeight?: number; quality?: number; name?: string } = {},
): Promise<SavedImage> {
  const { maxWidth = 1600, maxHeight = 1600, quality = 88, name } = opts;
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: maxWidth, height: maxHeight, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const url = await writeUpload(folder, `${name ?? randomId()}.jpg`, data);
  return { url, width: info.width, height: info.height };
}

export async function saveWebp(
  input: Buffer,
  folder: UploadFolder,
  opts: { maxWidth?: number; maxHeight?: number; quality?: number; name?: string } = {},
): Promise<SavedImage> {
  const { maxWidth = 1200, maxHeight = 1600, quality = 82, name } = opts;
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: maxWidth, height: maxHeight, fit: 'inside', withoutEnlargement: true })
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });
  const url = await writeUpload(folder, `${name ?? randomId()}.webp`, data);
  return { url, width: info.width, height: info.height };
}

export async function savePng(input: Buffer, folder: UploadFolder, name?: string): Promise<SavedImage> {
  const { data, info } = await sharp(input).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
  const url = await writeUpload(folder, `${name ?? randomId()}.png`, data);
  return { url, width: info.width, height: info.height };
}

export async function removeUpload(url: string | null | undefined): Promise<void> {
  if (!url) return;
  const file = uploadPathFromUrl(url);
  if (!file) return;
  await fs.rm(file, { force: true });
}

/** Reads an image from /uploads/... or downloads it from a public https URL. */
export async function readImageSource(url: string): Promise<Buffer> {
  const local = uploadPathFromUrl(url);
  if (local) {
    try {
      return await fs.readFile(local);
    } catch {
      throw new ApiError(404, 'An image for this item is missing on the server. Re-run the seed or upload it again.');
    }
  }
  if (/^https:\/\//i.test(url)) return safeFetchImage(url, { timeoutMs: 20_000 });
  throw new ApiError(400, 'Unsupported image location.');
}
