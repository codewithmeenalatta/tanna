import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Bookmark, BookmarkCheck, Download, ImageUp, Loader2, Share2, Sparkles } from 'lucide-react';
import { assetUrl, errorMessage, patch, post } from '../../lib/api';
import { DEFAULT_ANCHORS, drawGarment, loadImage, poseFromLandmarks } from '../../lib/overlay';
import { detectImagePose } from '../../lib/pose';
import { downloadImage, needsWatermark, shareImage } from '../../lib/download';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import BeforeAfter from './BeforeAfter';

const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** Same cap the server applies before compositing, so the preview matches the render. */
const MAX_W = 1200;
const MAX_H = 1600;

export default function PhotoTryOn({ dress, adjustments }) {
  const { t } = useTranslation();
  const { user, setUser } = useAuth();
  const toast = useToast();

  const inputRef = useRef(null);
  const canvasRef = useRef(null);
  const [photo, setPhoto] = useState(null); // { file, url, img }
  const [error, setError] = useState('');
  const [detect, setDetect] = useState('idle'); // idle | detecting | found | none
  const [pose, setPose] = useState(null);
  const [layer, setLayer] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [noCredits, setNoCredits] = useState(false);
  const [look, setLook] = useState(null);
  const [saving, setSaving] = useState(false);

  // Garment layer for the free preview.
  useEffect(() => {
    let cancelled = false;
    setLayer(null);
    if (dress?.tryOn?.layerUrl) {
      loadImage(assetUrl(dress.tryOn.layerUrl))
        .then((img) => !cancelled && setLayer(img))
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [dress?.tryOn?.layerUrl]);

  // A different outfit means a new render.
  useEffect(() => {
    setLook(null);
    setNoCredits(false);
  }, [dress?._id]);

  // Free the object URL when the photo changes or the studio closes.
  useEffect(() => () => photo?.url && URL.revokeObjectURL(photo.url), [photo?.url]);

  // Draw the free preview: the photo plus the garment, placed the way the server will place it.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !photo?.img) return;
    const { naturalWidth: nw, naturalHeight: nh } = photo.img;
    const scale = Math.min(1, MAX_W / nw, MAX_H / nh);
    const w = Math.round(nw * scale);
    const h = Math.round(nh * scale);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(photo.img, 0, 0, w, h);
    if (layer && detect !== 'detecting') {
      const anchors = dress?.tryOn?.anchors?.shoulderSpan ? dress.tryOn.anchors : DEFAULT_ANCHORS;
      drawGarment(ctx, layer, pose, w, h, anchors, adjustments);
    }
  }, [photo, layer, pose, detect, adjustments, dress, look]);

  const choose = async (file) => {
    setError('');
    if (!file) return;
    if (!TYPES.includes(file.type)) return setError(t('studio.photo.notImage'));
    if (file.size > MAX_BYTES) return setError(t('studio.photo.tooLarge'));
    const url = URL.createObjectURL(file);
    let img;
    try {
      img = await loadImage(url);
    } catch {
      URL.revokeObjectURL(url);
      return setError(t('studio.photo.notImage'));
    }
    if (Math.min(img.naturalWidth, img.naturalHeight) < 320 || Math.max(img.naturalWidth, img.naturalHeight) < 400) {
      URL.revokeObjectURL(url);
      return setError(t('studio.photo.tooSmall'));
    }
    setLook(null);
    setNoCredits(false);
    setPose(null);
    setPhoto({ file, url, img });
    setDetect('detecting');
    try {
      const landmarks = await detectImagePose(img);
      const found = poseFromLandmarks(landmarks, { minVisibility: 0.3 });
      setPose(found);
      setDetect(found ? 'found' : 'none');
    } catch (err) {
      console.warn('[studio] photo pose detection failed:', err?.message);
      setDetect('none');
    }
  };

  const render = async () => {
    if (!photo || !dress) return;
    setRendering(true);
    setNoCredits(false);
    try {
      const form = new FormData();
      form.append('photo', photo.file);
      form.append('dressId', dress._id);
      if (pose) form.append('pose', JSON.stringify(pose));
      form.append('adjustments', JSON.stringify(adjustments));
      const res = await post('/tryon/photo', form);
      setLook(res.data.look);
      if (res.data.credits) setUser((u) => (u ? { ...u, credits: { ...u.credits, ...res.data.credits } } : u));
    } catch (err) {
      if (err?.response?.status === 402) setNoCredits(true);
      else toast.error(errorMessage(err));
    } finally {
      setRendering(false);
    }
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

  const resultUrl = look ? assetUrl(look.resultImageUrl) : '';
  const filename = `taana-${dress?.slug ?? 'look'}.jpg`;
  const watermark = needsWatermark(user);

  const share = async () => {
    const outcome = await shareImage(resultUrl, {
      filename,
      title: dress.name,
      text: dress.name,
      url: `${window.location.origin}/product/${dress.slug}`,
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
          {error && (
            <p role="alert" className="text-sm text-sindoor">
              {error}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div>
      {fileInput}
      {look ? (
        <BeforeAfter before={photo.url} after={resultUrl} alt={`${t('studio.photo.result')}: ${dress?.name ?? ''}`} />
      ) : (
        <div className="relative overflow-hidden rounded-2xl bg-ink">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={`${t('studio.photo.preview')}: ${dress?.name ?? ''}`}
            className="mx-auto block max-h-[72dvh] w-auto max-w-full"
          />
          <span className="absolute left-3 top-3 rounded-full bg-ivory/90 px-3 py-1 text-xs text-ink">{t('studio.photo.preview')}</span>
          {rendering && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-ink/55 text-ivory" role="status">
              <Loader2 className="size-8 animate-spin" aria-hidden />
              <span className="text-[15px]">{t('studio.photo.rendering')}</span>
            </div>
          )}
        </div>
      )}

      <p className="mt-3 min-h-6 text-sm text-taupe" aria-live="polite">
        {look?.usedFallback
          ? t('studio.photo.fallback')
          : !look && detect === 'detecting'
            ? t('studio.photo.detecting')
            : !look && detect === 'found'
              ? t('studio.photo.detected')
              : !look && detect === 'none'
                ? t('studio.photo.notDetected')
                : ''}
      </p>
      {error && (
        <p role="alert" className="text-sm text-sindoor">
          {error}
        </p>
      )}

      {look ? (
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
          <button type="button" onClick={() => setLook(null)} className="btn btn-ghost">
            {t('studio.photo.newRender')}
          </button>
        </div>
      ) : (
        <div className="mt-3">
          {noCredits && (
            <div role="alert" className="mb-4 rounded-xl border border-sindoor/30 bg-sindoor-tint px-4 py-3 text-sm">
              {t('studio.photo.noCredits')}{' '}
              <Link to="/pricing" className="link font-medium">
                {t('studio.photo.upgrade')}
              </Link>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {user ? (
              <button type="button" onClick={render} disabled={rendering || detect === 'detecting' || !dress} className="btn btn-primary">
                <Sparkles className="size-4" aria-hidden />
                {rendering ? t('studio.photo.rendering') : t('studio.photo.render')}
              </button>
            ) : (
              <Link to={`/login?next=${encodeURIComponent(`/studio?dress=${dress?.slug ?? ''}&mode=photo`)}`} className="btn btn-primary">
                {t('studio.photo.signInToRender')}
              </Link>
            )}
            <button type="button" onClick={() => inputRef.current?.click()} disabled={rendering} className="btn btn-outline">
              <ImageUp className="size-4" aria-hidden />
              {t('studio.photo.replace')}
            </button>
          </div>
          {user && <p className="mt-2 text-sm text-taupe">{t('studio.photo.renderHint')}</p>}
        </div>
      )}
    </div>
  );
}
