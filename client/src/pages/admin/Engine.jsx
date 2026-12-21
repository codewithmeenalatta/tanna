import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useApi, useTitle } from '../../lib/useApi';
import { errorMessage, put } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { useToast } from '../../context/ToastContext';
import { ErrorState, Spinner } from '../../components/ui';
import { AdminHeader, Card, Pill, TableShell, td, th } from './adminUi';

const MODES = ['auto', 'smartfit', 'fashn', 'replicate', 'huggingface'];
const STATUS_TONE = { done: 'jade', failed: 'sindoor', processing: 'gold' };

export default function Engine() {
  const { t } = useTranslation();
  const toast = useToast();
  useTitle(t('admin.engine.title'));
  const { data, error, loading, reload, setData } = useApi('/admin/engine');
  const [mode, setMode] = useState('auto');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setMode(data.mode);
  }, [data]);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await put('/admin/engine', { mode });
      setData((d) => ({ ...d, ...res.data }));
      toast.success(t('admin.engine.saved'));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading && !data) return <Spinner />;

  const configured = Object.fromEntries(data.providers.map((p) => [p.key, p]));
  const dirty = mode !== data.mode;

  return (
    <div>
      <AdminHeader title={t('admin.engine.title')} intro={t('admin.engine.intro')} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card title={t('admin.engine.mode')}>
          <form onSubmit={save}>
            <fieldset className="space-y-2">
              <legend className="sr-only">{t('admin.engine.mode')}</legend>
              {MODES.map((m) => {
                const provider = configured[m];
                const unavailable = provider && !provider.configured && m !== 'huggingface';
                return (
                  <label
                    key={m}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition-colors ${mode === m ? 'border-jade bg-jade-tint/50' : 'border-line hover:border-ink'}`}
                  >
                    <input type="radio" name="engine-mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="mt-1 size-4 accent-jade" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 font-medium">
                        {t(`admin.engine.modes.${m}`)}
                        {unavailable && <Pill tone="gold">{t('admin.engine.needsKey')}</Pill>}
                      </span>
                      <span className="block text-sm text-taupe">{t(`admin.engine.hints.${m}`)}</span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
            <p className="mt-4 text-sm text-taupe">{t('admin.engine.noFallback')}</p>
            <div className="mt-5 flex flex-wrap items-center gap-4">
              <button type="submit" disabled={busy || !dirty} className="btn btn-primary">
                {busy ? t('admin.common.saving') : t('admin.common.save')}
              </button>
              <p className="text-sm" role="status">
                {t('admin.engine.effective', { name: t(`gallery.engine.${data.effective}`) })}
              </p>
            </div>
          </form>
        </Card>

        <div className="space-y-6">
          <Card title={t('admin.engine.providers')}>
            <ul className="space-y-3">
              {data.providers.map((p) => (
                <li key={p.key} className="flex items-start gap-3">
                  {p.configured ? (
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-jade" aria-hidden />
                  ) : (
                    <CircleAlert className="mt-0.5 size-5 shrink-0 text-[#9a7428]" aria-hidden />
                  )}
                  <div className="min-w-0">
                    <p className="font-medium">{t(`gallery.engine.${p.key}`)}</p>
                    <p className="text-sm text-taupe">
                      {!p.envVar ? t('admin.engine.builtIn') : p.configured ? t('admin.engine.configured', { env: p.envVar }) : t('admin.engine.missing', { env: p.envVar })}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            {data.hfSpaces?.length > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="font-medium">{t('admin.engine.spaces')}</p>
                <ol className="mt-2 space-y-1 text-sm">
                  {data.hfSpaces.map((space, i) => (
                    <li key={space} className="flex flex-wrap items-baseline gap-2">
                      <a href={`https://huggingface.co/spaces/${space}`} target="_blank" rel="noreferrer" className="link break-all">
                        {space}
                      </a>
                      {i === 0 && <Pill tone="jade">{t('admin.engine.mainSpace')}</Pill>}
                    </li>
                  ))}
                </ol>
                <p className="mt-2 text-sm text-taupe">{t('admin.engine.spacesHint')}</p>
              </div>
            )}
            <p className="mt-4 text-sm text-taupe">{t('admin.engine.restart')}</p>
          </Card>

          <Card title={t('admin.engine.last7')}>
            {data.last7Days.length ? (
              <TableShell label={t('admin.engine.last7')} minWidth="min-w-0">
                <thead>
                  <tr>
                    <th className={th}>{t('admin.engine.engineCol')}</th>
                    <th className={th}>{t('admin.common.status')}</th>
                    <th className={`${th} text-right`}>{t('admin.engine.count')}</th>
                    <th className={`${th} text-right`}>{t('admin.engine.avg')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.last7Days.map((r) => (
                    <tr key={`${r.engine}-${r.status}-${r.usedFallback}`}>
                      <td className={td}>
                        {t(`gallery.engine.${r.engine}`)}
                        {r.usedFallback && <span className="block text-xs text-taupe">{t('admin.engine.viaFallback')}</span>}
                      </td>
                      <td className={td}>
                        <Pill tone={STATUS_TONE[r.status] ?? 'neutral'}>{t(`admin.engine.statuses.${r.status}`)}</Pill>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{formatNumber(r.count)}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.avgMs ? t('admin.engine.seconds', { value: (r.avgMs / 1000).toFixed(1) }) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            ) : (
              <p className="text-sm text-taupe">{t('admin.common.none')}</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
