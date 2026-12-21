import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Camera, CameraOff, Download, FlipHorizontal2, Loader2, Sparkles } from 'lucide-react';
import { post, errorMessage, assetUrl } from '../../lib/api';
import { DEFAULT_ANCHORS, defaultPose, drawGarment, loadImage, poseFromLandmarks, smoothPose } from '../../lib/overlay';
import { getPoseLandmarker } from '../../lib/pose';
import { downloadImage, needsWatermark } from '../../lib/download';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../../components/ui';

const ERROR_KEYS = {
  NotAllowedError: 'denied',
  SecurityError: 'denied',
  NotFoundError: 'notFound',
  OverconstrainedError: 'notFound',
  NotReadableError: 'busy',
  AbortError: 'busy',
};

/** Frames without a body before the garment is hidden and the "step back" hint shows. */
const LOST_AFTER_FRAMES = 12;

/** Crops the middle 3:4 of a frame (the area the stage shows). */
function crop34(width, height) {
  const w = Math.min(width, Math.round((height * 3) / 4));
  const h = Math.min(height, Math.round((w * 4) / 3));
  return { w, h, x: Math.round((width - w) / 2), y: Math.round((height - h) / 2) };
}

export default function LiveCamera({ dress, adjustments, aiEnabled = false, onAiCapture }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const toast = useToast();

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(0);
  const landmarkerRef = useRef(null);
  const layerRef = useRef(null);
  const poseRef = useRef(null);
  const missedRef = useRef(0);
  const lastVideoTimeRef = useRef(-1);
  // The render loop reads these refs so it never restarts when props change.
  const adjustRef = useRef(adjustments);
  const anchorsRef = useRef(DEFAULT_ANCHORS);
  const mirrorRef = useRef(true);

  const [status, setStatus] = useState('idle'); // idle | starting | running | error
  const [errorKey, setErrorKey] = useState('');
  const [tracking, setTracking] = useState('idle'); // idle | loading | ready | off
  const [bodyFound, setBodyFound] = useState(false);
  const [mirror, setMirror] = useState(true);
  const [snapshot, setSnapshot] = useState(null); // { url, blob }
  const [saving, setSaving] = useState(false);
  const [savedLook, setSavedLook] = useState(null);

  adjustRef.current = adjustments;
  mirrorRef.current = mirror;

  // Load the garment layer whenever the outfit changes.
  useEffect(() => {
    let cancelled = false;
    anchorsRef.current = dress?.tryOn?.anchors?.shoulderSpan ? dress.tryOn.anchors : DEFAULT_ANCHORS;
    layerRef.current = null;
    if (dress?.tryOn?.layerUrl) {
      loadImage(assetUrl(dress.tryOn.layerUrl))
        .then((img) => {
          if (!cancelled) layerRef.current = img;
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [dress]);

  // Count a live try-on once per outfit per visit, after it has been on screen for a moment.
  const trackedRef = useRef(new Set());
  useEffect(() => {
    if (status !== 'running' || !dress?._id || trackedRef.current.has(dress._id)) return undefined;
    const timer = setTimeout(() => {
      trackedRef.current.add(dress._id);
      post('/tryon/track', { dressId: dress._id }).catch(() => {});
    }, 2500);
    return () => clearTimeout(timer);
  }, [status, dress?._id]);

  const renderFrame = useCallback(() => {
    rafRef.current = requestAnimationFrame(renderFrame);
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || !video.videoWidth) return;

    const w = video.videoWidth;
    const h = video.videoHeight;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    const mirrored = mirrorRef.current;

    ctx.save();
    if (mirrored) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, w, h);
    ctx.restore();

    const landmarker = landmarkerRef.current;
    if (landmarker && video.currentTime !== lastVideoTimeRef.current) {
      lastVideoTimeRef.current = video.currentTime;
      let next = null;
      try {
        const result = landmarker.detectForVideo(video, performance.now());
        next = poseFromLandmarks(result?.landmarks?.[0], { mirror: mirrored });
      } catch {
        next = null;
      }
      if (next) {
        missedRef.current = 0;
        poseRef.current = smoothPose(poseRef.current, next);
      } else if (++missedRef.current > LOST_AFTER_FRAMES) {
        poseRef.current = null;
      }
      const found = Boolean(poseRef.current);
      setBodyFound((prev) => (prev === found ? prev : found));
    }

    // Without tracking, place the garment on a standard pose so the sliders can position it.
    const pose = landmarker ? poseRef.current : defaultPose();
    if (pose && layerRef.current) {
      drawGarment(ctx, layerRef.current, pose, w, h, anchorsRef.current, adjustRef.current);
    }
  }, []);

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    poseRef.current = null;
    setBodyFound(false);
    setStatus('idle');
  }, []);

  const start = useCallback(async () => {
    setErrorKey('');
    if (!window.isSecureContext) {
      setErrorKey('insecure');
      setStatus('error');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorKey('notFound');
      setStatus('error');
      return;
    }
    setStatus('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      setStatus('running');
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(renderFrame);
    } catch (err) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setErrorKey(ERROR_KEYS[err?.name] ?? 'failed');
      setStatus('error');
      return;
    }

    if (!landmarkerRef.current) {
      setTracking('loading');
      try {
        landmarkerRef.current = await getPoseLandmarker('VIDEO');
        setTracking('ready');
      } catch (err) {
        console.warn('[studio] pose tracking unavailable:', err?.message);
        setTracking('off');
      }
    }
  }, [renderFrame]);

  // Release the camera when leaving the studio or switching modes.
  useEffect(() => () => stop(), [stop]);

  /**
   * Sends the camera frame itself (no drawn outfit) to the AI photo try-on. The frame keeps the
   * mirror setting, so the result faces the same way as the preview.
   */
  const captureForAi = () => {
    const video = videoRef.current;
    if (!video?.videoWidth || !onAiCapture) return;
    const { w, h, x, y } = crop34(video.videoWidth, video.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (mirrorRef.current) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, x, y, w, h, 0, 0, w, h);
    canvas.toBlob(
      (blob) => {
        if (blob) onAiCapture(new File([blob], 'camera-frame.jpg', { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.92,
    );
  };

  const takeSnapshot = () => {
    const source = canvasRef.current;
    if (!source?.width) return;
    // Keep the 3:4 area the stage shows, not the full (usually wider) camera frame.
    const { w: cropW, h: cropH, x, y } = crop34(source.width, source.height);
    const canvas = document.createElement('canvas');
    canvas.width = cropW;
    canvas.height = cropH;
    canvas.getContext('2d').drawImage(source, x, y, cropW, cropH, 0, 0, cropW, cropH);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        setSavedLook(null);
        setSnapshot({ blob, url: URL.createObjectURL(blob) });
      },
      'image/jpeg',
      0.92,
    );
  };

  const closeSnapshot = () => {
    if (snapshot?.url) URL.revokeObjectURL(snapshot.url);
    setSnapshot(null);
  };

  const saveSnapshot = async () => {
    if (!snapshot) return;
    setSaving(true);
    try {
      const form = new FormData();
      form.append('image', snapshot.blob, 'snapshot.jpg');
      form.append('dressId', dress._id);
      form.append('adjustments', JSON.stringify(adjustments));
      const res = await post('/tryon/snapshot', form);
      setSavedLook(res.data.look);
      toast.success(t('studio.live.savedToGallery'));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const running = status === 'running';
  const hint =
    status === 'starting'
      ? t('studio.live.starting')
      : running && tracking === 'loading'
        ? t('studio.live.loadingModel')
        : running && tracking === 'ready' && !bodyFound
          ? t('studio.live.stepBack')
          : running && tracking === 'off'
            ? t('studio.live.trackingOff')
            : '';

  return (
    <div>
      <div className="relative overflow-hidden rounded-t-[999px] rounded-b-2xl bg-ink sm:rounded-t-[320px]">
        <video ref={videoRef} playsInline muted className="pointer-events-none absolute h-px w-px opacity-0" aria-hidden />
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={dress ? `${t('studio.wearing')}: ${dress.name}` : t('studio.modeLive')}
          className={`block aspect-[3/4] w-full object-cover ${running ? '' : 'hidden'}`}
        />

        {!running && (
          <div className="flex aspect-[3/4] flex-col items-center justify-center gap-5 px-8 text-center text-ivory">
            {status === 'starting' ? (
              <Loader2 className="size-8 animate-spin" aria-hidden />
            ) : (
              <Camera className="size-9 opacity-80" aria-hidden />
            )}
            {status === 'error' ? (
              <p role="alert" className="max-w-xs text-[15px] leading-relaxed">
                {t(`studio.live.${errorKey}`)}
              </p>
            ) : (
              <p className="max-w-xs text-[15px] leading-relaxed text-ivory/80">{t('studio.live.privacy')}</p>
            )}
            <button type="button" onClick={start} disabled={status === 'starting'} className="btn bg-ivory text-ink hover:bg-paper">
              {status === 'error' ? t('common.retry') : t('studio.live.start')}
            </button>
          </div>
        )}

        {running && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center px-6" aria-live="polite">
            {hint ? (
              <span className="rounded-full bg-ink/75 px-4 py-2 text-center text-sm text-ivory">{hint}</span>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full bg-ink/60 px-3 py-1.5 text-xs text-ivory">
                <span className="size-2 rounded-full bg-[#6fcf97]" aria-hidden />
                {t('studio.live.tracking')}
              </span>
            )}
          </div>
        )}
      </div>

      {aiEnabled && (
        <div className="mt-4">
          {user ? (
            <button type="button" onClick={captureForAi} disabled={!running} className="btn btn-primary w-full sm:w-auto">
              <Sparkles className="size-4" aria-hidden />
              {t('studio.live.captureAi')}
            </button>
          ) : (
            <Link to={`/login?next=${encodeURIComponent(`/studio?dress=${dress?.slug ?? ''}&mode=live`)}`} className="btn btn-primary w-full sm:w-auto">
              <Sparkles className="size-4" aria-hidden />
              {t('studio.live.signInForAi')}
            </Link>
          )}
          <p className="mt-2 text-sm text-taupe">{t('studio.live.captureAiHint')}</p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={takeSnapshot} disabled={!running} className={aiEnabled ? 'btn btn-outline' : 'btn btn-primary'}>
          <Camera className="size-4" aria-hidden />
          {t('studio.live.snapshot')}
        </button>
        <button
          type="button"
          onClick={() => setMirror((m) => !m)}
          aria-pressed={mirror}
          disabled={!running}
          className="btn btn-outline"
        >
          <FlipHorizontal2 className="size-4" aria-hidden />
          {t('studio.live.mirror')}
        </button>
        {running && (
          <button type="button" onClick={stop} className="btn btn-ghost">
            <CameraOff className="size-4" aria-hidden />
            {t('studio.live.stop')}
          </button>
        )}
      </div>

      <Modal open={Boolean(snapshot)} onClose={closeSnapshot} title={t('studio.live.snapshotTitle')}>
        {snapshot && (
          <div>
            <img src={snapshot.url} alt={dress ? `${t('studio.wearing')}: ${dress.name}` : ''} className="w-full rounded-xl" />
            <div className="mt-5 flex flex-wrap gap-3">
              {user ? (
                savedLook ? (
                  <Link to="/account/gallery" className="btn btn-primary">
                    {t('nav.myLooks')}
                  </Link>
                ) : (
                  <button type="button" onClick={saveSnapshot} disabled={saving} className="btn btn-primary">
                    {saving ? t('common.saving') : t('studio.live.saveToGallery')}
                  </button>
                )
              ) : (
                <Link to={`/login?next=${encodeURIComponent(`/studio?dress=${dress?.slug ?? ''}&mode=live`)}`} className="btn btn-primary">
                  {t('studio.live.signInToSave')}
                </Link>
              )}
              <button
                type="button"
                onClick={() => downloadImage(snapshot.url, `taana-${dress?.slug ?? 'look'}.jpg`, { watermark: needsWatermark(user) })}
                className="btn btn-outline"
              >
                <Download className="size-4" aria-hidden />
                {t('studio.photo.download')}
              </button>
              <button type="button" onClick={closeSnapshot} className="btn btn-ghost">
                {t('studio.live.retake')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
