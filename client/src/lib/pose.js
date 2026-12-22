/**
 * Loads MediaPipe's pose landmarker at runtime instead of bundling it (Vite cannot pre-bundle
 * @mediapipe/tasks-vision cleanly). The runtime is copied to /vendor/mediapipe by
 * scripts/copy-mediapipe.mjs on `npm install`; jsDelivr is the fallback.
 */

const LOCAL_BASE = '/vendor/mediapipe';
// Keep in step with the @mediapipe/tasks-vision version in package.json.
const CDN_BASE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const REMOTE_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';

let visionPromise = null;
const landmarkers = new Map();

async function importVision() {
  try {
    const href = new URL(`${LOCAL_BASE}/vision_bundle.mjs`, window.location.origin).href;
    const mod = await import(/* @vite-ignore */ href);
    return { mod, wasmBase: new URL(`${LOCAL_BASE}/wasm`, window.location.origin).href };
  } catch (err) {
    console.warn('[pose] local MediaPipe runtime unavailable, using the CDN copy:', err?.message);
    const mod = await import(/* @vite-ignore */ `${CDN_BASE}/vision_bundle.mjs`);
    return { mod, wasmBase: `${CDN_BASE}/wasm` };
  }
}

async function modelPath() {
  try {
    const res = await fetch(`${LOCAL_BASE}/pose_landmarker_lite.task`, { method: 'HEAD' });
    const type = res.headers.get('content-type') ?? '';
    // A missing file falls through to the SPA's index.html, so check it is not HTML.
    if (res.ok && !type.includes('text/html')) return `${LOCAL_BASE}/pose_landmarker_lite.task`;
  } catch {
    // offline or blocked: use the remote model
  }
  return REMOTE_MODEL;
}

async function vision() {
  if (!visionPromise) {
    visionPromise = (async () => {
      const { mod, wasmBase } = await importVision();
      const fileset = await mod.FilesetResolver.forVisionTasks(wasmBase);
      return { mod, fileset, model: await modelPath() };
    })().catch((err) => {
      visionPromise = null; // allow a retry
      throw err;
    });
  }
  return visionPromise;
}

/**
 * Returns a shared PoseLandmarker for 'VIDEO' (live camera) or 'IMAGE' (photo) mode.
 * Tries the GPU delegate first and falls back to the CPU.
 */
export function getPoseLandmarker(runningMode = 'VIDEO') {
  if (!landmarkers.has(runningMode)) {
    const promise = (async () => {
      const { mod, fileset, model } = await vision();
      const options = (delegate) => ({
        baseOptions: { modelAssetPath: model, delegate },
        runningMode,
        numPoses: runningMode === 'IMAGE' ? 2 : 1, // two, so a photo with someone else in it can be flagged
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      try {
        return await mod.PoseLandmarker.createFromOptions(fileset, options('GPU'));
      } catch (err) {
        console.warn('[pose] GPU delegate failed, using CPU:', err?.message);
        return mod.PoseLandmarker.createFromOptions(fileset, options('CPU'));
      }
    })().catch((err) => {
      landmarkers.delete(runningMode);
      throw err;
    });
    landmarkers.set(runningMode, promise);
  }
  return landmarkers.get(runningMode);
}

/** Detects the people in a still image element or canvas; resolves to one landmark list per person. */
export async function detectImagePoses(source) {
  const landmarker = await getPoseLandmarker('IMAGE');
  return landmarker.detect(source)?.landmarks ?? [];
}

// MediaPipe pose landmark indexes.
const SHOULDERS = [11, 12];
const HIPS = [23, 24];
const KNEES_AND_ANKLES = [25, 26, 27, 28];

/**
 * How much of the body a photo shows, from detectImagePoses():
 * 'full' (down to the knees or lower), 'half' (waist-up), 'unclear' (no shoulders found),
 * 'none' (nobody found) or 'multiple' (more than one person).
 */
export function framingOf(poses) {
  if (!poses?.length) return 'none';
  if (poses.length > 1) return 'multiple';
  const lm = poses[0];
  const inFrame = (i) => (lm[i]?.visibility ?? 0) >= 0.5 && lm[i].x >= 0 && lm[i].x <= 1 && lm[i].y >= 0 && lm[i].y <= 1;
  if (!SHOULDERS.some(inFrame)) return 'unclear';
  if (KNEES_AND_ANKLES.some(inFrame)) return 'full';
  // A long skirt can hide the knees: hips high in the frame still mean the legs are in the photo.
  const hips = HIPS.filter(inFrame).map((i) => lm[i].y);
  return hips.length && Math.max(...hips) < 0.6 ? 'full' : 'half';
}

/** Outfits that reach below the waist (everything but tops, blazers and co-ord tops, as on the server). */
export function needsFullBody(type) {
  return Boolean(type) && !['blazer', 'top', 'co-ord'].includes(type);
}
