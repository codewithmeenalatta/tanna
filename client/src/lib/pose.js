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
        numPoses: 1,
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

/** Detects the pose in a still image element or canvas; resolves to MediaPipe landmarks or null. */
export async function detectImagePose(source) {
  const landmarker = await getPoseLandmarker('IMAGE');
  const result = landmarker.detect(source);
  return result?.landmarks?.[0] ?? null;
}
