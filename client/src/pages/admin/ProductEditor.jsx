import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft, ImagePlus, Layers, RotateCcw, X } from 'lucide-react';
import { useApi, useTitle } from '../../lib/useApi';
import { assetUrl, errorMessage, fieldErrors, patch, post } from '../../lib/api';
import { useToast } from '../../context/ToastContext';
import { ErrorState, Field, Spinner } from '../../components/ui';
import { AdminHeader, Card } from './adminUi';

const STYLES = ['ethnic', 'western'];
const TYPES = ['anarkali', 'lehenga', 'saree', 'kurta-set', 'sharara', 'gown', 'maxi', 'midi', 'mini', 'jumpsuit', 'blazer', 'co-ord', 'shirt-dress', 'top'];
const OCCASIONS = ['party', 'office', 'casual', 'wedding', 'festive'];
const FITS = ['slim', 'regular', 'relaxed'];
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const STATUSES = ['draft', 'published', 'archived'];
const PATTERNS = ['plain', 'floral', 'buti', 'check', 'stripe', 'dots', 'print', 'camo', 'zari'];
const DEFAULT_ANCHORS = { shoulderY: 0.14, shoulderSpan: 0.3667, hipY: 0.45 };

const EMPTY = {
  name: '',
  slug: '',
  description: '',
  style: 'ethnic',
  type: 'saree',
  occasions: [],
  fit: 'regular',
  price: '',
  mrp: '',
  color: { name: '', hex: '#8a7a6a' },
  fabric: '',
  care: '',
  sizes: Object.fromEntries(SIZES.map((s) => [s, { on: true, stock: 10 }])),
  tags: '',
  status: 'draft',
  isFeatured: false,
  palette: { base: '#8a7a6a', trim: '#5a4f45', accent: '#b9aa9a', pattern: 'plain' },
  anchors: DEFAULT_ANCHORS,
  regenerateLayer: false,
};

const sizeRows = (sizes) => SIZES.filter((s) => sizes[s].on).map((s) => ({ size: s, stock: Number(sizes[s].stock) || 0 }));

function fromDress(d) {
  return {
    name: d.name,
    slug: d.slug,
    description: d.description ?? '',
    style: d.style,
    type: d.type,
    occasions: d.occasions ?? [],
    fit: d.fit ?? 'regular',
    price: String(d.price),
    mrp: String(d.mrp),
    color: { name: d.color?.name ?? '', hex: d.color?.hex ?? '#8a7a6a' },
    fabric: d.fabric ?? '',
    care: d.care ?? '',
    sizes: Object.fromEntries(
      SIZES.map((s) => {
        const row = d.sizes?.find((x) => x.size === s);
        return [s, { on: Boolean(row), stock: row?.stock ?? 0 }];
      }),
    ),
    tags: (d.tags ?? []).join(', '),
    status: d.status,
    isFeatured: Boolean(d.isFeatured),
    palette: d.tryOn?.palette ?? EMPTY.palette,
    anchors: d.tryOn?.anchors ?? DEFAULT_ANCHORS,
    regenerateLayer: false,
  };
}

/** Keyed by product id so moving between products (or to a new one) starts from a fresh form. */
export default function ProductEditorRoute() {
  const { id } = useParams();
  return <ProductEditor key={id ?? 'new'} id={id} />;
}

function ProductEditor({ id }) {
  const isNew = !id;
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  useTitle(isNew ? t('admin.editor.newTitle') : t('admin.editor.editTitle'));

  const existing = useApi(isNew ? null : `/admin/dresses/${id}`);
  const [form, setForm] = useState(EMPTY);
  const [dress, setDress] = useState(null);
  const [keep, setKeep] = useState([]);
  const [newImages, setNewImages] = useState([]); // { file, url }
  // The photo the AI try-on drapes: { url } of a product photo or { upload: n } of a new one.
  const [aiPhoto, setAiPhoto] = useState(null);
  const [layerFile, setLayerFile] = useState(null); // { file, url }
  const [tryOnTouched, setTryOnTouched] = useState(false);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const photosRef = useRef(null);
  const layerRef = useRef(null);

  useEffect(() => {
    if (existing.data) {
      setDress(existing.data);
      setForm(fromDress(existing.data));
      setKeep(existing.data.images.map((i) => i.url));
      setAiPhoto(existing.data.tryOn?.aiGarmentUrl ? { url: existing.data.tryOn.aiGarmentUrl } : null);
    }
  }, [existing.data]);

  // Release preview URLs.
  useEffect(() => () => newImages.forEach((i) => URL.revokeObjectURL(i.url)), [newImages]);
  useEffect(() => () => layerFile && URL.revokeObjectURL(layerFile.url), [layerFile]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const setTryOn = (key, value) => {
    setTryOnTouched(true);
    setForm((f) => ({ ...f, [key]: value }));
  };

  const addPhotos = (files) => {
    const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 5 - newImages.length);
    setNewImages((prev) => [...prev, ...list.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
  };

  const removeNewImage = (n) => {
    setNewImages((prev) => prev.filter((_, i) => i !== n));
    setAiPhoto((choice) => {
      if (!choice || !('upload' in choice) || choice.upload < n) return choice;
      if (choice.upload > n) return { upload: choice.upload - 1 };
      // The chosen new photo is gone: go back to the saved AI photo.
      return dress?.tryOn?.aiGarmentUrl ? { url: dress.tryOn.aiGarmentUrl } : null;
    });
  };

  // The AI photo as it will be saved: the choice while the product still has it, else the main photo.
  const keptUrls = (dress?.images ?? []).map((img) => img.url).filter((url) => keep.includes(url));
  const aiChoice =
    aiPhoto && ('url' in aiPhoto ? keptUrls.includes(aiPhoto.url) : aiPhoto.upload < newImages.length)
      ? aiPhoto
      : keptUrls.length
        ? { url: keptUrls[0] }
        : newImages.length
          ? { upload: 0 }
          : null;
  const isAiPhoto = (photo) => Boolean(aiChoice) && ('url' in photo ? aiChoice.url === photo.url : aiChoice.upload === photo.upload);

  const submit = async (e) => {
    e.preventDefault();
    setErrors({});
    setBusy(true);
    const data = {
      name: form.name,
      slug: form.slug.trim() || undefined,
      description: form.description,
      style: form.style,
      type: form.type,
      occasions: form.occasions,
      fit: form.fit,
      price: Number(form.price),
      mrp: Number(form.mrp || form.price),
      color: form.color,
      fabric: form.fabric,
      care: form.care,
      // Sales change stock while the editor is open, so untouched stock is not sent back over them.
      sizes: !dress || JSON.stringify(sizeRows(form.sizes)) !== JSON.stringify(sizeRows(fromDress(dress).sizes)) ? sizeRows(form.sizes) : undefined,
      tags: form.tags
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      status: form.status,
      isFeatured: form.isFeatured,
      keepImages: keep,
      ...(aiChoice ? { aiPhoto: aiChoice } : {}),
      regenerateLayer: form.regenerateLayer,
      // A new product draws its layer from the colour unless the layer settings were changed.
      ...(isNew && !tryOnTouched ? {} : { palette: form.palette, anchors: { ...form.anchors } }),
    };
    const body = new FormData();
    body.append('data', JSON.stringify(data));
    newImages.forEach((i) => body.append('images', i.file));
    if (layerFile) body.append('layer', layerFile.file);
    try {
      if (isNew) {
        const res = await post('/admin/dresses', body);
        toast.success(t('admin.editor.created'));
        navigate(`/admin/products/${res.data._id}`, { replace: true });
      } else {
        const res = await patch(`/admin/dresses/${id}`, body);
        toast.success(t('admin.editor.saved'));
        setDress(res.data);
        setForm(fromDress(res.data));
        setKeep(res.data.images.map((i) => i.url));
        setAiPhoto(res.data.tryOn?.aiGarmentUrl ? { url: res.data.tryOn.aiGarmentUrl } : null);
        setNewImages([]);
        setLayerFile(null);
      }
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (existing.error) return <ErrorState message={existing.error} onRetry={existing.reload} />;
  if (!isNew && !dress) return <Spinner />;

  const err = (key) => errors[key];
  const layerPreview = layerFile?.url ?? assetUrl(dress?.tryOn?.layerUrl);

  return (
    <form onSubmit={submit} noValidate>
      <Link to="/admin/products" className="mb-3 inline-flex items-center gap-1.5 text-sm text-taupe hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden />
        {t('admin.editor.back')}
      </Link>
      <AdminHeader title={isNew ? t('admin.editor.newTitle') : form.name || t('admin.editor.editTitle')}>
        {!isNew && dress?.status === 'published' && (
          <Link to={`/product/${dress.slug}`} className="btn btn-ghost">
            {t('admin.editor.viewInShop')}
          </Link>
        )}
        <button type="submit" disabled={busy} className="btn btn-primary">
          {busy ? t('admin.common.saving') : isNew ? t('admin.editor.create') : t('admin.editor.save')}
        </button>
      </AdminHeader>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Card title={t('admin.editor.basics')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="p-name" label={t('admin.editor.name')} error={err('name')}>
                <input id="p-name" className="field" value={form.name} onChange={(e) => set('name', e.target.value)} required />
              </Field>
              <Field id="p-slug" label={t('admin.editor.slug')} error={err('slug')} hint={t('admin.editor.slugHint')} optional>
                <input id="p-slug" className="field" value={form.slug} onChange={(e) => set('slug', e.target.value.toLowerCase())} />
              </Field>
              <Field id="p-style" label={t('admin.editor.style')} error={err('style')}>
                <select id="p-style" className="field" value={form.style} onChange={(e) => set('style', e.target.value)}>
                  {STYLES.map((s) => (
                    <option key={s} value={s}>
                      {t(`catalog.style.${s}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="p-type" label={t('admin.editor.type')} error={err('type')}>
                <select id="p-type" className="field" value={form.type} onChange={(e) => set('type', e.target.value)}>
                  {TYPES.map((s) => (
                    <option key={s} value={s}>
                      {t(`catalog.type.${s}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="p-fit" label={t('admin.editor.fit')} error={err('fit')}>
                <select id="p-fit" className="field" value={form.fit} onChange={(e) => set('fit', e.target.value)}>
                  {FITS.map((s) => (
                    <option key={s} value={s}>
                      {t(`catalog.fit.${s}`)}
                    </option>
                  ))}
                </select>
              </Field>
              <fieldset>
                <legend className="label">{t('admin.editor.occasions')}</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {OCCASIONS.map((o) => (
                    <label key={o} className="inline-flex min-h-9 items-center gap-2 text-[15px]">
                      <input
                        type="checkbox"
                        className="size-4 accent-jade"
                        checked={form.occasions.includes(o)}
                        onChange={(e) => set('occasions', e.target.checked ? [...form.occasions, o] : form.occasions.filter((x) => x !== o))}
                      />
                      {t(`catalog.occasion.${o}`)}
                    </label>
                  ))}
                </div>
                {err('occasions') && <p className="mt-1.5 text-sm text-sindoor">{err('occasions')}</p>}
              </fieldset>
              <div className="sm:col-span-2">
                <Field id="p-desc" label={t('admin.editor.description')} error={err('description')}>
                  <textarea id="p-desc" rows={4} className="field" value={form.description} onChange={(e) => set('description', e.target.value)} />
                </Field>
              </div>
            </div>
          </Card>

          <Card title={t('admin.editor.pricing')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="p-price" label={t('admin.editor.price')} error={err('price')}>
                <input id="p-price" type="number" min="1" inputMode="numeric" className="field" value={form.price} onChange={(e) => set('price', e.target.value)} />
              </Field>
              <Field id="p-mrp" label={t('admin.editor.mrp')} error={err('mrp')}>
                <input id="p-mrp" type="number" min="1" inputMode="numeric" className="field" value={form.mrp} onChange={(e) => set('mrp', e.target.value)} />
              </Field>
            </div>
          </Card>

          <Card title={t('admin.editor.details')}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="p-cname" label={t('admin.editor.colorName')} error={err('color.name')}>
                <input id="p-cname" className="field" value={form.color.name} onChange={(e) => set('color', { ...form.color, name: e.target.value })} />
              </Field>
              <Field id="p-chex" label={t('admin.editor.colorHex')} error={err('color.hex')}>
                <div className="flex gap-2">
                  <input
                    type="color"
                    aria-label={t('admin.editor.colorHex')}
                    className="h-11 w-14 shrink-0 cursor-pointer rounded-lg border border-line bg-ivory p-1"
                    value={form.color.hex}
                    onChange={(e) => set('color', { ...form.color, hex: e.target.value })}
                  />
                  <input id="p-chex" className="field font-mono" value={form.color.hex} onChange={(e) => set('color', { ...form.color, hex: e.target.value })} />
                </div>
              </Field>
              <Field id="p-fabric" label={t('admin.editor.fabric')} error={err('fabric')} optional>
                <input id="p-fabric" className="field" value={form.fabric} onChange={(e) => set('fabric', e.target.value)} />
              </Field>
              <Field id="p-care" label={t('admin.editor.care')} error={err('care')} optional>
                <input id="p-care" className="field" value={form.care} onChange={(e) => set('care', e.target.value)} />
              </Field>
              <div className="sm:col-span-2">
                <Field id="p-tags" label={t('admin.editor.tags')} error={err('tags')} hint={t('admin.editor.tagsHint')} optional>
                  <input id="p-tags" className="field" value={form.tags} onChange={(e) => set('tags', e.target.value)} />
                </Field>
              </div>
            </div>
          </Card>

          <Card title={t('admin.editor.sizes')}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {SIZES.map((s) => (
                <div key={s} className={`rounded-lg border px-3 py-2.5 ${form.sizes[s].on ? 'border-line bg-paper' : 'border-dashed border-line'}`}>
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      className="size-4 accent-jade"
                      checked={form.sizes[s].on}
                      onChange={(e) => set('sizes', { ...form.sizes, [s]: { ...form.sizes[s], on: e.target.checked } })}
                      aria-label={t('admin.editor.sizeOn', { size: s })}
                    />
                    {s}
                  </label>
                  <input
                    type="number"
                    min="0"
                    inputMode="numeric"
                    disabled={!form.sizes[s].on}
                    aria-label={t('admin.editor.stockFor', { size: s })}
                    className="field mt-2 disabled:opacity-40"
                    value={form.sizes[s].stock}
                    onChange={(e) => set('sizes', { ...form.sizes, [s]: { ...form.sizes[s], stock: e.target.value } })}
                  />
                </div>
              ))}
            </div>
            {err('sizes') && <p className="mt-2 text-sm text-sindoor">{err('sizes')}</p>}
          </Card>

          <Card title={t('admin.editor.photos')}>
            <p className="mb-4 text-sm text-taupe">{t('admin.editor.photosHint')}</p>
            <ul className="flex flex-wrap gap-3">
              {(dress?.images ?? []).map((img, n) => {
                const kept = keep.includes(img.url);
                return (
                  <li key={img.url} className="relative">
                    <img src={assetUrl(img.url)} alt="" className={`h-32 w-24 rounded-t-[999px] rounded-b-md object-cover ${kept ? '' : 'opacity-30 grayscale'}`} />
                    <button
                      type="button"
                      onClick={() => setKeep(kept ? keep.filter((u) => u !== img.url) : [...keep, img.url])}
                      aria-pressed={!kept}
                      aria-label={kept ? t('admin.editor.removePhoto', { n: n + 1 }) : t('admin.editor.keepPhoto', { n: n + 1 })}
                      className="absolute -right-2 -top-2 grid size-8 place-items-center rounded-full border border-line bg-ivory shadow-sm hover:bg-sand"
                    >
                      {kept ? <X className="size-4" aria-hidden /> : <RotateCcw className="size-4" aria-hidden />}
                    </button>
                    <AiPhotoRadio
                      n={n + 1}
                      checked={kept && isAiPhoto({ url: img.url })}
                      disabled={!kept}
                      onChange={() => setAiPhoto({ url: img.url })}
                    />
                  </li>
                );
              })}
              {newImages.map((img, n) => (
                <li key={img.url} className="relative">
                  <img src={img.url} alt="" className="h-32 w-24 rounded-t-[999px] rounded-b-md object-cover ring-2 ring-jade" />
                  <button
                    type="button"
                    onClick={() => removeNewImage(n)}
                    aria-label={t('admin.editor.removePhoto', { n: (dress?.images?.length ?? 0) + n + 1 })}
                    className="absolute -right-2 -top-2 grid size-8 place-items-center rounded-full border border-line bg-ivory shadow-sm hover:bg-sand"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                  <AiPhotoRadio
                    n={(dress?.images?.length ?? 0) + n + 1}
                    checked={isAiPhoto({ upload: n })}
                    onChange={() => setAiPhoto({ upload: n })}
                  />
                </li>
              ))}
              {newImages.length < 5 && (
                <li>
                  <button
                    type="button"
                    onClick={() => photosRef.current?.click()}
                    className="flex h-32 w-24 flex-col items-center justify-center gap-1 rounded-t-[999px] rounded-b-md border-2 border-dashed border-line text-sm text-taupe hover:border-jade hover:text-jade"
                  >
                    <ImagePlus className="size-5" aria-hidden />
                    {t('admin.editor.addPhotos')}
                  </button>
                </li>
              )}
            </ul>
            <p id="ai-photo-hint" className="mt-4 text-sm text-taupe">
              {t('admin.editor.aiPhotoHint')}
            </p>
            {err('aiPhoto') && <p className="mt-2 text-sm text-sindoor">{err('aiPhoto')}</p>}
            <input
              ref={photosRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                addPhotos(e.target.files ?? []);
                e.target.value = '';
              }}
            />
            {err('images') && <p className="mt-2 text-sm text-sindoor">{err('images')}</p>}
          </Card>
        </div>

        <div className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          <Card title={t('admin.editor.visibility')}>
            <Field id="p-status" label={t('admin.editor.status')} error={err('status')}>
              <select id="p-status" className="field" value={form.status} onChange={(e) => set('status', e.target.value)}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`admin.status.${s}`)}
                  </option>
                ))}
              </select>
            </Field>
            <label className="mt-4 flex min-h-9 items-center gap-2 text-[15px]">
              <input type="checkbox" className="size-4 accent-jade" checked={form.isFeatured} onChange={(e) => set('isFeatured', e.target.checked)} />
              {t('admin.editor.featured')}
            </label>
          </Card>

          <Card title={t('admin.editor.layer')}>
            <p className="mb-4 text-sm text-taupe">{t('admin.editor.layerHint')}</p>
            <div className="mb-4 grid place-items-center rounded-lg border border-line bg-[repeating-conic-gradient(#efe7da_0%_25%,#fbf8f2_0%_50%)] bg-[length:20px_20px] p-3">
              {layerPreview ? (
                <img src={layerPreview} alt={t('admin.editor.layer')} className="h-64 w-auto" />
              ) : (
                <p className="flex h-40 items-center gap-2 text-sm text-taupe">
                  <Layers className="size-4" aria-hidden />
                  {t('admin.editor.layerAfterSave')}
                </p>
              )}
            </div>

            <fieldset className="grid grid-cols-3 gap-3">
              <legend className="label">{t('admin.editor.palette')}</legend>
              {['base', 'trim', 'accent'].map((k) => (
                <label key={k} className="text-sm">
                  <span className="mb-1 block text-taupe">{t(`admin.editor.${k}`)}</span>
                  <input
                    type="color"
                    className="h-10 w-full cursor-pointer rounded-lg border border-line bg-ivory p-1"
                    value={form.palette[k]}
                    onChange={(e) => setTryOn('palette', { ...form.palette, [k]: e.target.value })}
                  />
                </label>
              ))}
            </fieldset>
            <div className="mt-3">
              <Field id="p-pattern" label={t('admin.editor.pattern')}>
                <select id="p-pattern" className="field" value={form.palette.pattern} onChange={(e) => setTryOn('palette', { ...form.palette, pattern: e.target.value })}>
                  {PATTERNS.map((p) => (
                    <option key={p} value={p}>
                      {t(`admin.editor.patterns.${p}`)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <fieldset className="mt-4 grid grid-cols-3 gap-3">
              <legend className="label">{t('admin.editor.anchors')}</legend>
              {['shoulderY', 'shoulderSpan', 'hipY'].map((k) => (
                <label key={k} className="text-sm">
                  <span className="mb-1 block text-taupe">{t(`admin.editor.${k}`)}</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1"
                    className="field"
                    value={form.anchors[k]}
                    onChange={(e) => setTryOn('anchors', { ...form.anchors, [k]: e.target.value })}
                  />
                </label>
              ))}
            </fieldset>
            {(err('anchors.shoulderY') || err('anchors.shoulderSpan') || err('anchors.hipY')) && (
              <p className="mt-2 text-sm text-sindoor">{err('anchors.shoulderY') || err('anchors.shoulderSpan') || err('anchors.hipY')}</p>
            )}

            <div className="mt-4 space-y-3">
              {!isNew && (
                <label className="flex items-start gap-2 text-[15px]">
                  <input type="checkbox" className="mt-1 size-4 accent-jade" checked={form.regenerateLayer} onChange={(e) => set('regenerateLayer', e.target.checked)} />
                  {t('admin.editor.regenerate')}
                </label>
              )}
              <button type="button" onClick={() => layerRef.current?.click()} className="btn btn-outline w-full">
                <Layers className="size-4" aria-hidden />
                {t('admin.editor.uploadLayer')}
              </button>
              {layerFile && (
                <p className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{t('admin.editor.layerFile', { name: layerFile.file.name })}</span>
                  <button type="button" onClick={() => setLayerFile(null)} className="link shrink-0">
                    {t('common.remove')}
                  </button>
                </p>
              )}
              <input
                ref={layerRef}
                type="file"
                accept="image/png,image/webp"
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setLayerFile({ file, url: URL.createObjectURL(file) });
                  e.target.value = '';
                }}
              />
            </div>
          </Card>
        </div>
      </div>
    </form>
  );
}

/** Marks the photo the AI try-on drapes onto shoppers. Radios share a name, so one is chosen. */
function AiPhotoRadio({ n, checked, disabled = false, onChange }) {
  const { t } = useTranslation();
  return (
    <label className={`mt-2 flex min-h-9 items-center gap-1.5 text-sm ${disabled ? 'text-taupe/60' : checked ? 'font-medium text-jade' : 'text-taupe'}`}>
      <input
        type="radio"
        name="ai-photo"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-label={t('admin.editor.aiPhotoN', { n })}
        aria-describedby="ai-photo-hint"
        className="size-4 accent-jade"
      />
      {t('admin.editor.aiPhoto')}
    </label>
  );
}
