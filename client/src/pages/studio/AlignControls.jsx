import { useTranslation } from 'react-i18next';
import { RotateCcw } from 'lucide-react';
import { ADJUSTMENT_LIMITS } from '../../lib/overlay';

const KEYS = ['scale', 'width', 'length', 'y', 'x', 'rotation'];

function display(key, value) {
  if (key === 'rotation') return `${value > 0 ? '+' : ''}${value.toFixed(1)}°`;
  if (key === 'x' || key === 'y') return `${value > 0 ? '+' : ''}${Math.round(value * 100)}%`;
  return `${Math.round(value * 100)}%`;
}

/** Sliders for the six fit adjustments (same ranges the server accepts). */
export default function AlignControls({ value, onChange, onReset }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="align-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="align-title" className="text-[15px] font-medium">
          {t('studio.align')}
        </h2>
        <button type="button" onClick={onReset} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm text-taupe hover:bg-sand hover:text-ink">
          <RotateCcw className="size-3.5" aria-hidden />
          {t('studio.reset')}
        </button>
      </div>
      <p className="text-sm text-taupe">{t('studio.alignHint')}</p>
      <div className="mt-3 grid grid-cols-2 gap-x-5 gap-y-3">
        {KEYS.map((key) => {
          const { min, max, step } = ADJUSTMENT_LIMITS[key];
          const id = `adj-${key}`;
          return (
            <div key={key}>
              <div className="flex items-baseline justify-between text-sm">
                <label htmlFor={id}>{t(`studio.adjust.${key}`)}</label>
                <output htmlFor={id} className="tabular-nums text-taupe">
                  {display(key, value[key])}
                </output>
              </div>
              <input
                id={id}
                type="range"
                min={min}
                max={max}
                step={step}
                value={value[key]}
                onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
                className="mt-1 h-6 w-full cursor-pointer accent-jade"
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
