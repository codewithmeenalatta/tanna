import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { env } from '../config/env';
import { SEED_DRESSES } from '../seed/catalogData';
import { restoreCatalogFiles } from '../seed/runSeed';

// Pexels is replaced by a tiny image, so the test never touches the network.
const fetchImage = vi.hoisted(() => vi.fn());
vi.mock('../utils/safeFetch', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/safeFetch')>()),
  safeFetchImage: fetchImage,
}));

describe('restoreCatalogFiles', () => {
  it('puts back missing product photos and try-on layers, and leaves existing ones alone', async () => {
    fetchImage.mockResolvedValue(await sharp({ create: { width: 8, height: 12, channels: 3, background: '#9a3b2f' } }).jpeg().toBuffer());
    for (const folder of ['catalog', 'layers']) await fs.rm(path.join(env.paths.uploadDir, folder), { recursive: true, force: true });

    await restoreCatalogFiles(() => {});
    expect(fetchImage).toHaveBeenCalledTimes(SEED_DRESSES.reduce((n, d) => n + d.photos.length, 0));
    for (const d of SEED_DRESSES) {
      await expect(fs.access(path.join(env.paths.uploadDir, 'catalog', `${d.slug}.webp`))).resolves.toBeUndefined();
      await expect(fs.access(path.join(env.paths.uploadDir, 'layers', `${d.slug}-layer.png`))).resolves.toBeUndefined();
    }

    fetchImage.mockClear();
    await restoreCatalogFiles(() => {});
    expect(fetchImage).not.toHaveBeenCalled();
  });
});
