import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronsLeftRight, Columns2 } from 'lucide-react';

/**
 * The try-on result, shown whole. "Compare" adds a before/after slider; its range input underneath
 * makes it work with keys and touch.
 */
export default function BeforeAfter({ before, after, alt }) {
  const { t } = useTranslation();
  const [compare, setCompare] = useState(false);
  const [pos, setPos] = useState(50);
  return (
    <div className="relative select-none overflow-hidden rounded-2xl bg-ink">
      <img src={before} alt="" className="block max-h-[72dvh] w-full object-contain" draggable={false} />
      <img
        src={after}
        alt={alt}
        className="absolute inset-0 block h-full w-full object-contain"
        style={{ clipPath: `inset(0 0 0 ${compare ? pos : 0}%)` }}
        draggable={false}
      />
      {compare && (
        <>
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-ivory shadow-[0_0_0_1px_rgba(34,30,27,0.2)]" style={{ left: `${pos}%` }} aria-hidden>
            <span className="absolute top-1/2 left-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-ivory text-ink shadow-md">
              <ChevronsLeftRight className="size-5" />
            </span>
          </div>
          <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-ink/70 px-3 py-1 text-xs text-ivory">{t('studio.photo.before')}</span>
          <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-ivory/90 px-3 py-1 text-xs text-ink">{t('studio.photo.after')}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={pos}
            onChange={(e) => setPos(Number(e.target.value))}
            aria-label={t('studio.photo.compareLabel')}
            className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
          />
        </>
      )}
      <button
        type="button"
        aria-pressed={compare}
        onClick={() => setCompare((c) => !c)}
        className="absolute bottom-3 left-1/2 z-10 inline-flex min-h-11 -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-ivory/95 px-4 text-sm font-medium text-ink shadow-md hover:bg-ivory"
      >
        <Columns2 className="size-4" aria-hidden />
        {compare ? t('studio.photo.showResult') : t('studio.photo.compare')}
      </button>
    </div>
  );
}
