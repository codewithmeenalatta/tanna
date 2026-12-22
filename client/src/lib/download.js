import { api } from './api';
import { loadImage } from './overlay';

/** Free-plan downloads carry a small Taana mark; paid plans include HD downloads without it. */
export function needsWatermark(user) {
  return !user || user.credits?.plan === 'free';
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Downloads a file from the API through the session. A plain link to the API would not carry the
 * session cookie, which is partitioned to the storefront when the API is on another site.
 */
export async function downloadFile(path, filename) {
  triggerDownload((await api.get(path, { responseType: 'blob' })).data, filename);
}

function drawMark(ctx, width, height) {
  const size = Math.max(14, Math.round(width / 40));
  ctx.save();
  ctx.font = `600 ${size}px "Bodoni Moda", Georgia, serif`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(246, 241, 232, 0.85)';
  ctx.shadowColor = 'rgba(34, 30, 27, 0.45)';
  ctx.shadowBlur = size / 3;
  ctx.fillText('Taana', width - size, height - size * 0.8);
  ctx.restore();
}

/** Renders an image (URL or canvas) to a JPEG blob, optionally with the mark. */
export async function imageToBlob(source, { watermark = false, quality = 0.92 } = {}) {
  const img = typeof source === 'string' ? await loadImage(source) : source;
  const width = img.naturalWidth ?? img.width;
  const height = img.naturalHeight ?? img.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);
  if (watermark) drawMark(ctx, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not export image'))), 'image/jpeg', quality));
}

export async function downloadImage(source, filename, options) {
  triggerDownload(await imageToBlob(source, options), filename);
}

/**
 * Shares an image with the Web Share API when the device supports sharing files; otherwise
 * shares (or copies) a link. Resolves to 'shared', 'copied' or 'cancelled'.
 */
export async function shareImage(source, { filename, title, text, url, watermark }) {
  try {
    const blob = await imageToBlob(source, { watermark });
    const file = new File([blob], filename, { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title, text });
      return 'shared';
    }
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return 'shared';
    }
  } catch (err) {
    if (err?.name === 'AbortError') return 'cancelled';
  }
  await navigator.clipboard?.writeText(url);
  return 'copied';
}
