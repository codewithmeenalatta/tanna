/**
 * Copies MediaPipe's pose runtime into public/vendor/mediapipe so the try-on studio loads it
 * from our own origin at runtime (no bundling of @mediapipe/tasks-vision, which Vite trips over).
 * Also downloads the small pose model once. Safe to run repeatedly; runs after `npm install`.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision');
const target = path.join(root, 'public', 'vendor', 'mediapipe');
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (!(await exists(source))) {
    console.log('[mediapipe] @mediapipe/tasks-vision is not installed yet; skipping copy.');
    return;
  }
  await fs.mkdir(path.join(target, 'wasm'), { recursive: true });
  await fs.copyFile(path.join(source, 'vision_bundle.mjs'), path.join(target, 'vision_bundle.mjs'));
  for (const file of await fs.readdir(path.join(source, 'wasm'))) {
    await fs.copyFile(path.join(source, 'wasm', file), path.join(target, 'wasm', file));
  }
  const pkg = JSON.parse(await fs.readFile(path.join(source, 'package.json'), 'utf8'));
  console.log(`[mediapipe] runtime ${pkg.version} copied to public/vendor/mediapipe`);

  const modelPath = path.join(target, 'pose_landmarker_lite.task');
  if (await exists(modelPath)) return;
  try {
    const res = await fetch(MODEL_URL, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await fs.writeFile(modelPath, Buffer.from(await res.arrayBuffer()));
    console.log('[mediapipe] pose model downloaded');
  } catch (err) {
    console.warn(`[mediapipe] Could not download the pose model (${err.message}). The studio will fetch it from Google at runtime instead.`);
  }
}

main().catch((err) => {
  // Never fail `npm install` because of this step.
  console.warn('[mediapipe] setup skipped:', err.message);
});
