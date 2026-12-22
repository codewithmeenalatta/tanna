import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Bookmark, BookmarkCheck, Download, ImageUp, Loader2, RotateCcw, Share2, Sparkles } from 'lucide-react';
import { assetUrl, errorMessage, get, patch, post } from '../../lib/api';
import { modelName, PHOTO_EXTENDER } from '../../lib/aiModels';
import { loadImage, poseFromLandmarks } from '../../lib/overlay';
import { detectImagePoses, framingOf, needsFullBody } from '../../lib/pose';
import { downloadImage, needsWatermark, shareImage } from '../../lib/download';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import BeforeAfter from './BeforeAfter';

const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const POLL_MS = 2000;

/** "about 3 h 20 min" / "about 4 min" for quota resets. */
function waitText(t, seconds) {
  if (!seconds) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.max(1, Math.round((seconds % 3600) / 60));
  return h ? t('studio.ai.waitHours', { h, m }) : t('studio.ai.waitMinutes', { m });
}

/**
 * Photo try-on: the shopper's own photo beside the real product photo, then one AI render.
 * With an AI engine the server answers at once and renders in the background; this polls the look
 * until it is done or failed. `handoff` is a frame captured from the live camera to render at once.
 */
export default function PhotoTryOn({ dress, adjustments, engine, handoff, onHandoffUsed, onPickUpper }) {
  const { t } = useTranslation();
  const { user, setUser } = useAuth();
  const toast = useToast();
  const ai = engine ? engine.ai : true;

  const inputRef = useRef(null);
  const [photo, setPhoto] = useState(null); // { file, url }
  const [pose, setPose] = useState(null);
  const [framing, setFraming] = useState(null); // see framingOf(); null when detection did not run
  const [extend, setExtend] = useState(false);
  const [inputError, setInputError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [phase, setPhase] = useState('idle'); // idle | sending | processing | done | failed
  const [look, setLook] = useState(null);
  const [failure, setFailure] = useState(null); // { code, retryAfterSec } | { message }
  const [noCredits, setNoCredits] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const startedRef = useRef(0);
  const lookIdRef = useRef(null);
  const busy = phase === 'sending' || phase === 'processing';
  // A waist-up photo with an outfit that reaches below the waist: warn before a credit is spent.
  const halfForLong = framing === 'half' && needsFullBody(dress?.type);
  const extending = ai && halfForLong && extend;

  // Free the object URL when the photo changes or the studio closes.
  useEffect(() => () => photo?.url && URL.revokeObjectURL(photo.url), [photo?.url]);

  // A different outfit starts a new try-on, unless a render is still running.
  useEffect(() => {
    if (phase === 'done' || phase === 'failed') {
      setPhase('idle');
      setLook(null);
      setFailure(null);
    }
    setNoCredits(false);
  }, [dress?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Elapsed seconds while rendering.
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - startedRef.current) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  const applyCredits = useCallback(
    (credits) => {
      if (credits) setUser((u) => (u ? { ...u, credits: { ...u.credits, ...credits } } : u));
    },
    [setUser],
  );

  // Poll the look while the AI renders it.
  useEffect(() => {
    if (phase !== 'processing' || !look?._id) return undefined;
    const id = look._id;
    const timer = setTimeout(async () => {
      try {
        const data = await get(`/tryon/looks/${id}`);
        if (lookIdRef.current !== id) return;
        applyCredits(data.credits);
        setLook(data.look);
        if (data.look.status === 'done') setPhase('done');
        else if (data.look.status === 'failed') {
          setFailure({ code: data.look.errorCode || 'failed', retryAfterSec: data.look.retryAfterSec });
          setPhase('failed');
        }
      } catch (err) {
        // A dropped poll is retried on the next tick; only a missing look ends the wait.
        if (err?.response?.status === 404) {
          setFailure({ message: errorMessage(err) });
          setPhase('failed');
        } else {
          setLook((l) => ({ ...l }));
        }
      }
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [phase, look, applyCredits]);

  const generate = useCallback(
    async (file = photo?.file, poseData = pose) => {
      if (!file || !dress) return;
      setPhase('sending');
      setFailure(null);
      setNoCredits(false);
      setLook(null);
      startedRef.current = Date.now();
      setElapsed(0);
      try {
        const form = new FormData();
        form.append('photo', file);
        form.append('dressId', dress._id);
        if (poseData) form.append('pose', JSON.stringify(poseData));
        if (adjustments) form.append('adjustments', JSON.stringify(adjustments));
        if (extending) form.append('extend', 'true');
        const res = await post('/tryon/photo', form);
        applyCredits(res.data.credits);
        lookIdRef.current = res.data.look._id;
        setLook(res.data.look);
        setPhase(res.data.look.status === 'done' ? 'done' : 'processing');
      } catch (err) {
        setPhase('failed');
        if (err?.response?.status === 402) {
          setNoCredits(true);
          setFailure(null);
        } else {
          setFailure({ message: errorMessage(err) });
        }
      }
    },
    [photo?.file, pose, dress, adjustments, extending, applyCredits],
  );

  const choose = useCallback(
    async (file, { autoStart = false } = {}) => {
      setInputError('');
      if (!file) return;
      if (!TYPES.includes(file.type)) return setInputError(t('studio.photo.notImage'));
      if (file.size > MAX_BYTES) return setInputError(t('studio.photo.tooLarge'));
      const url = URL.createObjectURL(file);
      let img;
      try {
        img = await loadImage(url);
      } catch {
        URL.revokeObjectURL(url);
        return setInputError(t('studio.photo.notImage'));
      }
      if (Math.min(img.naturalWidth, img.naturalHeight) < 320 || Math.max(img.naturalWidth, img.naturalHeight) < 400) {
        URL.revokeObjectURL(url);
        return setInputError(t('studio.photo.tooSmall'));
      }
      setPhoto({ file, url });
      setPhase('idle');
      setLook(null);
      setFailure(null);
      setNoCredits(false);

      // The framing check runs for every photo; Smart Pose-Fit also places the garment from the pose.
      let found = null;
      let frame = null;
      try {
        const poses = await detectImagePoses(img);
        frame = framingOf(poses);
        if (!ai) found = poseFromLandmarks(poses[0] ?? null, { minVisibility: 0.3 });
      } catch (err) {
        console.warn('[studio] photo pose detection failed:', err?.message);
      }
      setPose(found);
      setFraming(frame);
      setExtend(false);
      // A camera frame is usually waist-up: hold a long outfit back so the shopper sees the choice first.
      if (autoStart && !(frame === 'half' && needsFullBody(dress?.type))) generate(file, found);
    },
    [ai, dress?.type, generate, t],
  );

  // A frame captured from the live camera: show it and start the render straight away.
  // The ref keeps one capture to one render (and one credit) when effects run twice.
  const usedHandoffRef = useRef(null);
  useEffect(() => {
    if (!handoff?.file || usedHandoffRef.current === handoff.id) return;
    usedHandoffRef.current = handoff.id;
    onHandoffUsed?.();
    choose(handoff.file, { autoStart: Boolean(user) });
  }, [handoff?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = () => {
    lookIdRef.current = null;
    setPhase('idle');
    setLook(null);
    setFailure(null);
  };

  const toggleSave = async () => {
    if (!look) return;
    setSaving(true);
    try {
      const res = await patch(`/tryon/looks/${look._id}`, { savedToGallery: !look.savedToGallery });
      setLook((l) => ({ ...l, savedToGallery: res.data?.savedToGallery ?? !l.savedToGallery }));
      if (!look.savedToGallery) toast.success(t('toast.saved'));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const lookDress = look?.dress && typeof look.dress === 'object' ? look.dress : dress;
  const resultUrl = look?.status === 'done' ? assetUrl(look.resultImageUrl) : '';
  const filename = `taana-${lookDress?.slug ?? 'look'}.jpg`;
  const watermark = needsWatermark(user);

  const share = async () => {
    const outcome = await shareImage(resultUrl, {
      filename,
      title: lookDress.name,
      text: lookDress.name,
      url: `${window.location.origin}/product/${lookDress.slug}`,
      watermark,
    });
    if (outcome === 'copied') toast.success(t('studio.photo.linkCopied'));
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    choose(e.dataTransfer.files?.[0]);
  };

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept={TYPES.join(',')}
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        choose(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
  );

  if (!photo) {
    return (
      <div>
        {fileInput}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`flex aspect-[3/4] flex-col items-center justify-center gap-5 rounded-t-[999px] rounded-b-2xl border-2 border-dashed px-8 text-center transition-colors sm:rounded-t-[320px] ${
            dragging ? 'border-jade bg-jade-tint' : 'border-line bg-ivory'
          }`}
        >
          <ImageUp className="size-9 text-jade" aria-hidden />
          <button type="button" onClick={() => inputRef.current?.click()} className="btn btn-primary">
            {t('studio.photo.upload')}
          </button>
          <p className="max-w-xs text-sm leading-relaxed text-taupe">{t('studio.photo.dropHint')}</p>
          {inputError && (
            <p role="alert" className="text-sm text-sindoor">
              {inputError}
            </p>
          )}
        </div>
      </div>
    );
  }

  /* ---------- result ---------- */
  if (phase === 'done' && look) {
    const model = modelName(look.model);
    return (
      <div>
        {fileInput}
        <BeforeAfter key={resultUrl} before={assetUrl(look.personImageUrl) || photo.url} after={resultUrl} alt={`${t('studio.photo.result')}: ${lookDress?.name ?? ''}`} />
        <p className="mt-3 text-sm text-taupe">
          {model ? t('studio.ai.madeWith', { model }) : t('studio.ai.madeWithSmartFit')}
          {look.usedFallback ? ` ${t('studio.ai.backupUsed')}` : ''}
          {look.extended ? ` ${t('studio.framing.extendedNote')}` : ''}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={toggleSave} disabled={saving} aria-pressed={look.savedToGallery} className="btn btn-primary">
            {look.savedToGallery ? <BookmarkCheck className="size-4" aria-hidden /> : <Bookmark className="size-4" aria-hidden />}
            {look.savedToGallery ? t('studio.photo.saved') : t('studio.photo.saveLook')}
          </button>
          <button type="button" onClick={() => downloadImage(resultUrl, filename, { watermark })} className="btn btn-outline">
            <Download className="size-4" aria-hidden />
            {t('studio.photo.download')}
          </button>
          <button type="button" onClick={share} className="btn btn-outline">
            <Share2 className="size-4" aria-hidden />
            {t('studio.photo.share')}
          </button>
          <button type="button" onClick={reset} className="btn btn-ghost">
            {t('studio.photo.newRender')}
          </button>
        </div>
      </div>
    );
  }

  /* ---------- compose / rendering / failed ---------- */
  const progress = look?.progress;
  const progressModel = modelName(progress?.model);
  let statusLine = '';
  if (phase === 'sending') statusLine = t('studio.ai.uploading');
  else if (phase === 'processing') {
    if (progress?.model?.toLowerCase() === PHOTO_EXTENDER) statusLine = t('studio.framing.extending');
    else if (!progress || !progressModel || progress.phase === 'connecting') statusLine = t('studio.ai.connecting', { model: progressModel || t('studio.ai.theAi') });
    else if (progress.phase === 'queued') {
      statusLine =
        typeof progress.queuePosition === 'number'
          ? progress.queuePosition === 0
            ? t('studio.ai.next', { model: progressModel })
            : t('studio.ai.queued', { model: progressModel, count: progress.queuePosition })
          : t('studio.ai.waiting', { model: progressModel });
    } else statusLine = t('studio.ai.generating', { model: progressModel });
  }
  const failureCode = failure?.code;

  return (
    <div>
      {fileInput}
      <div className="relative">
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <figure className="min-w-0">
            <div className="aspect-[3/4] overflow-hidden rounded-t-[999px] rounded-b-xl bg-sand">
              <img src={photo.url} alt={t('studio.ai.yourPhoto')} className="h-full w-full object-cover" />
            </div>
            <figcaption className="mt-2 truncate text-sm text-taupe">{t('studio.ai.yourPhoto')}</figcaption>
          </figure>
          <figure className="min-w-0">
            <div className="aspect-[3/4] overflow-hidden rounded-t-[999px] rounded-b-xl bg-sand">
              {lookDress?.images?.[0]?.url && (
                <img src={assetUrl(lookDress.images[0].url)} alt={lookDress.images[0].alt || lookDress.name} className="h-full w-full object-cover" />
              )}
            </div>
            <figcaption className="mt-2 truncate text-sm">{lookDress?.name}</figcaption>
          </figure>
        </div>

        {busy && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-xl bg-ink/70 px-6 text-center text-ivory" role="status" aria-live="polite">
            <Loader2 className="size-9 animate-spin" aria-hidden />
            <p className="max-w-xs font-display text-xl leading-snug">{ai ? t('studio.ai.draping') : t('studio.ai.drawing')}</p>
            <p className="max-w-xs text-sm text-ivory/85">{statusLine}</p>
            {progress?.attempt > 1 && <p className="max-w-xs text-sm text-ivory/85">{t('studio.ai.tryingBackup')}</p>}
            <p className="text-sm tabular-nums text-ivory/70">{t('studio.ai.elapsed', { s: elapsed })}</p>
          </div>
        )}
      </div>

      {phase === 'failed' && (failure || noCredits) && (
        <div role="alert" className="mt-5 rounded-xl border border-sindoor/30 bg-sindoor-tint px-4 py-4">
          {noCredits ? (
            <p className="text-[15px]">
              {t('studio.photo.noCredits')}{' '}
              <Link to="/pricing" className="link font-medium">
                {t('studio.photo.upgrade')}
              </Link>
            </p>
          ) : failureCode ? (
            <>
              <p className="font-medium">{t(`studio.ai.errors.${failureCode}.title`)}</p>
              <p className="mt-1 text-[15px] text-ink/80">
                {t(`studio.ai.errors.${failureCode}.body`, { wait: waitText(t, failure.retryAfterSec) || t(failureCode === 'quota' ? 'studio.ai.later' : 'studio.ai.soon') })}{' '}
                {t('studio.ai.creditBack')}
              </p>
              {look?.model?.toLowerCase() === PHOTO_EXTENDER ? <p className="mt-1 text-[15px] text-ink/80">{t('studio.framing.extendFailed')}</p> : null}
            </>
          ) : (
            <p className="text-[15px]">{failure.message}</p>
          )}
        </div>
      )}

      {!busy && halfForLong ? (
        <div role="status" className="mt-5 rounded-xl border border-gold/40 bg-gold/15 px-4 py-4">
          <p className="font-medium">{t('studio.framing.halfTitle')}</p>
          <p className="mt-1 text-[15px] text-ink/80">{t('studio.framing.halfBody', { name: dress.name })}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => inputRef.current?.click()} className="btn btn-outline">
              <ImageUp className="size-4" aria-hidden />
              {t('studio.framing.uploadFull')}
            </button>
            {onPickUpper ? (
              <button type="button" onClick={onPickUpper} className="btn btn-outline">
                {t('studio.framing.pickTop')}
              </button>
            ) : null}
          </div>
          {ai ? (
            <label className="mt-4 flex cursor-pointer items-start gap-3">
              <input type="checkbox" checked={extend} onChange={(e) => setExtend(e.target.checked)} className="mt-1 size-4 shrink-0 accent-jade" />
              <span>
                <span className="font-medium">{t('studio.framing.extend')}</span>
                <span className="block text-sm text-taupe">{t('studio.framing.extendHint')}</span>
              </span>
            </label>
          ) : null}
        </div>
      ) : null}
      {!busy && ['multiple', 'unclear', 'none'].includes(framing) ? (
        <p role="status" className="mt-5 rounded-xl border border-gold/40 bg-gold/15 px-4 py-3 text-[15px]">
          {t(`studio.framing.${framing}`)}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {user ? (
          <button type="button" onClick={() => generate()} disabled={busy || !dress || noCredits} className="btn btn-primary">
            {phase === 'failed' ? <RotateCcw className="size-4" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
            {phase === 'failed' ? t('common.retry') : ai ? t('studio.ai.generate') : t('studio.ai.generateBasic')}
          </button>
        ) : (
          <Link to={`/login?next=${encodeURIComponent(`/studio?dress=${dress?.slug ?? ''}&mode=photo`)}`} className="btn btn-primary">
            {t('studio.photo.signInToRender')}
          </Link>
        )}
        <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="btn btn-outline">
          <ImageUp className="size-4" aria-hidden />
          {t('studio.photo.replace')}
        </button>
      </div>
      {inputError && (
        <p role="alert" className="mt-2 text-sm text-sindoor">
          {inputError}
        </p>
      )}
      {user && !busy && <p className="mt-2 text-sm text-taupe">{ai ? t('studio.ai.hint') : t('studio.photo.renderHint')}</p>}
    </div>
  );
}
