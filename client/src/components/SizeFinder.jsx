import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CircleCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { errorMessage, fieldErrors, post } from '../lib/api';
import { Field, Modal } from './ui';

export const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
export const SIZE_CHART = {
  XS: { bust: 81, waist: 66, hip: 89 },
  S: { bust: 86, waist: 71, hip: 94 },
  M: { bust: 91, waist: 76, hip: 99 },
  L: { bust: 97, waist: 81, hip: 104 },
  XL: { bust: 102, waist: 86, hip: 109 },
  XXL: { bust: 107, waist: 91, hip: 114 },
};

const FIT_OPTIONS = [
  ['slim', 'sizeFinder.fitSlim'],
  ['regular', 'sizeFinder.fitRegular'],
  ['relaxed', 'sizeFinder.fitRelaxed'],
];

export function SizeChart({ highlight }) {
  const { t } = useTranslation();
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[420px] text-left text-sm">
        <caption className="mb-2 text-left text-sm text-taupe">{t('sizeFinder.chart')}</caption>
        <thead>
          <tr className="border-b border-line text-taupe">
            <th scope="col" className="py-2 pr-3 font-medium">
              {t('cart.size')}
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              {t('sizeFinder.bust')}
            </th>
            <th scope="col" className="py-2 pr-3 font-medium">
              {t('sizeFinder.waist')}
            </th>
            <th scope="col" className="py-2 font-medium">
              {t('sizeFinder.hip')}
            </th>
          </tr>
        </thead>
        <tbody>
          {SIZES.map((s) => (
            <tr key={s} className={`border-b border-line/70 ${s === highlight ? 'bg-jade-tint font-medium' : ''}`}>
              <th scope="row" className="py-2 pr-3 font-medium">
                {s}
              </th>
              <td className="py-2 pr-3">{SIZE_CHART[s].bust}</td>
              <td className="py-2 pr-3">{SIZE_CHART[s].waist}</td>
              <td className="py-2">{SIZE_CHART[s].hip}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Modal that recommends a size from height/weight (and optional bust, waist, hip). */
export default function SizeFinder({ open, onClose, dress, onChoose }) {
  const { t } = useTranslation();
  const { user, refresh } = useAuth();
  const m = user?.measurements ?? {};
  const [form, setForm] = useState(() => ({
    heightCm: m.heightCm ?? '',
    weightKg: m.weightKg ?? '',
    bustCm: m.bustCm ?? '',
    waistCm: m.waistCm ?? '',
    hipCm: m.hipCm ?? '',
    fitPreference: m.fitPreference ?? 'regular',
    save: Boolean(user),
  }));
  const [result, setResult] = useState(null);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage('');
    try {
      const res = await post('/size-finder', { ...form, save: Boolean(user && form.save), dressId: dress?._id });
      setResult(res.data);
      if (res.data.saved) refresh();
    } catch (err) {
      setErrors(fieldErrors(err));
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const numberField = (key, labelKey, optional = false) => (
    <Field id={`sf-${key}`} label={t(labelKey)} error={errors[key]?.[0]} optional={optional}>
      <input
        id={`sf-${key}`}
        type="number"
        inputMode="decimal"
        className="field"
        value={form[key]}
        onChange={set(key)}
        required={!optional}
        aria-invalid={Boolean(errors[key])}
      />
    </Field>
  );

  const stockFor = (size) => result?.stock?.[size];

  return (
    <Modal open={open} onClose={onClose} title={t('sizeFinder.title')} wide>
      <div className="grid gap-8 md:grid-cols-[1.1fr_1fr]">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <p className="text-[15px] text-taupe">{t('sizeFinder.intro')}</p>
          <div className="grid grid-cols-2 gap-3">
            {numberField('heightCm', 'sizeFinder.height')}
            {numberField('weightKg', 'sizeFinder.weight')}
          </div>
          <div className="grid grid-cols-3 gap-3">
            {numberField('bustCm', 'sizeFinder.bust', true)}
            {numberField('waistCm', 'sizeFinder.waist', true)}
            {numberField('hipCm', 'sizeFinder.hip', true)}
          </div>
          <fieldset>
            <legend className="label">{t('sizeFinder.fitPref')}</legend>
            <div className="grid grid-cols-3 gap-2">
              {FIT_OPTIONS.map(([value, key]) => (
                <label
                  key={value}
                  className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-2 text-center text-sm transition-colors ${
                    form.fitPreference === value ? 'border-jade bg-jade-tint text-jade' : 'border-line hover:border-ink/40'
                  }`}
                >
                  <input type="radio" name="fitPreference" value={value} checked={form.fitPreference === value} onChange={set('fitPreference')} className="sr-only" />
                  {t(key)}
                </label>
              ))}
            </div>
          </fieldset>
          {user ? (
            <label className="flex items-center gap-2.5 text-sm">
              <input type="checkbox" checked={form.save} onChange={set('save')} className="size-4 accent-jade" />
              {t('sizeFinder.saveToProfile')}
            </label>
          ) : null}
          {message && !Object.keys(errors).length ? <p className="text-sm text-sindoor">{message}</p> : null}
          <button type="submit" className="btn btn-primary w-full" disabled={busy}>
            {busy ? t('sizeFinder.finding') : t('sizeFinder.submit')}
          </button>
        </form>

        <div aria-live="polite">
          {result ? (
            <div className="animate-rise rounded-xl border border-jade/30 bg-jade-tint/60 p-5">
              <p className="flex items-center gap-2 text-sm text-jade">
                <CircleCheck className="size-4" aria-hidden />
                {t(`sizeFinder.confidence.${result.confidence}`)}
              </p>
              <p className="mt-2 font-display text-3xl">{t('sizeFinder.result', { size: result.size })}</p>
              {result.alternative ? (
                <p className="mt-2 text-[15px] text-taupe">
                  {t('sizeFinder.alternative', {
                    size: result.alternative,
                    direction: SIZES.indexOf(result.alternative) > SIZES.indexOf(result.size) ? t('sizeFinder.looser') : t('sizeFinder.closer'),
                  })}
                </p>
              ) : null}
              <ul className="mt-3 space-y-1 text-sm text-taupe">
                {result.notes.map((n) => (
                  <li key={n}>{t(n)}</li>
                ))}
                {!form.bustCm && !form.waistCm && !form.hipCm ? (
                  <li>{t('sizeFinder.estimated', { bust: result.estimated.bust, waist: result.estimated.waist, hip: result.estimated.hip })}</li>
                ) : null}
              </ul>
              {result.stock && stockFor(result.size) === 0 ? <p className="mt-3 text-sm text-sindoor">{t('product.outOfStock', { size: result.size })}</p> : null}
              {onChoose && (!result.stock || stockFor(result.size) > 0) ? (
                <button
                  type="button"
                  className="btn btn-primary mt-4 w-full"
                  onClick={() => {
                    onChoose(result.size);
                    onClose();
                  }}
                >
                  {t('sizeFinder.useSize', { size: result.size })}
                </button>
              ) : null}
            </div>
          ) : null}
          <div className={result ? 'mt-6' : ''}>
            <SizeChart highlight={result?.size} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
