import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApi, useTitle } from '../../lib/useApi';
import { assetUrl, errorMessage } from '../../lib/api';
import { downloadFile } from '../../lib/download';
import { useToast } from '../../context/ToastContext';
import { formatDate, formatINR, formatNumber } from '../../lib/format';
import { ErrorState, Spinner } from '../../components/ui';
import { AdminHeader, CHART, Card, FilterTabs, ORDER_STATUS_TONE, Pill, TableShell, td, th } from './adminUi';

const RANGES = [7, 30, 90];

function Delta({ now, prev, days }) {
  const { t } = useTranslation();
  if (!prev) return <p className="mt-1 text-xs text-taupe">{t('admin.overview.noPrev', { days })}</p>;
  const pct = Math.round(((now - prev) / prev) * 100);
  const key = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return <p className={`mt-1 text-xs ${pct < 0 ? 'text-sindoor' : 'text-taupe'}`}>{t(`admin.overview.${key}`, { pct: Math.abs(pct), days })}</p>;
}

function Kpi({ label, value, children }) {
  return (
    <div className="rounded-xl border border-line bg-ivory px-4 py-4 sm:px-5">
      <p className="text-sm text-taupe">{label}</p>
      <p className="mt-1 font-display text-2xl tabular-nums sm:text-3xl">{value}</p>
      {children}
    </div>
  );
}

function ChartTooltip({ active, payload, label, lang, money, ordersLabel }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-ivory px-3 py-2 text-sm shadow-sm">
      <p className="mb-1 text-taupe">{formatDate(label, lang, { day: 'numeric', month: 'short' })}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2">
          <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
          <span>{p.name}</span>
          <span className="ml-auto pl-4 font-medium tabular-nums">{money ? formatINR(p.value) : formatNumber(p.value)}</span>
        </p>
      ))}
      {ordersLabel ? (
        <p className="flex text-taupe">
          {ordersLabel}
          <span className="ml-auto pl-4 tabular-nums">{formatNumber(payload[0].payload.orders)}</span>
        </p>
      ) : null}
    </div>
  );
}

function Legend({ items }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-4 text-sm">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          <span className="size-3 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

function DataTable({ rows, columns, lang }) {
  const { t } = useTranslation();
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-taupe hover:text-ink">{t('admin.common.table')}</summary>
      <div className="mt-2 max-h-64 overflow-auto">
        <table className="w-full text-left">
          <thead>
            <tr>
              <th className="py-1.5 pr-4 font-medium text-taupe">{t('admin.overview.day')}</th>
              {columns.map((c) => (
                <th key={c.key} className="py-1.5 pr-4 text-right font-medium text-taupe">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.day} className="border-t border-line/60">
                <td className="py-1.5 pr-4">{formatDate(r.day, lang, { day: 'numeric', month: 'short' })}</td>
                {columns.map((c) => (
                  <td key={c.key} className="py-1.5 pr-4 text-right tabular-nums">
                    {c.money ? formatINR(r[c.key]) : formatNumber(r[c.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** A simple ranked list with proportional bars, for small breakdowns. */
function BarList({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="flex justify-between gap-3 text-sm">
            <span>{r.label}</span>
            <span className="tabular-nums text-taupe">{formatNumber(r.value)}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-sand">
            <div className="h-2 rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: CHART.live }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Cash on delivery against online payments: one bar split by revenue, with each side's numbers. */
function PaymentSplit({ payments }) {
  const { t } = useTranslation();
  const sides = [
    { key: 'cod', label: t('admin.overview.cod'), color: CHART.photo, ...payments.cod },
    { key: 'online', label: t('admin.overview.online'), color: CHART.live, ...payments.online },
  ];
  const total = sides[0].revenue + sides[1].revenue;
  if (!total) return <p className="text-sm text-taupe">{t('admin.overview.empty')}</p>;
  return (
    <div>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {sides.map((s) => (s.revenue ? <div key={s.key} style={{ width: `${(s.revenue / total) * 100}%`, background: s.color }} /> : null))}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-4">
        {sides.map((s) => (
          <div key={s.key}>
            <dt className="flex items-center gap-2 text-sm text-taupe">
              <span className="size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
            </dt>
            <dd className="mt-1 font-display text-xl tabular-nums">{formatINR(s.revenue)}</dd>
            <dd className="text-sm text-taupe">
              {t('admin.overview.share', { pct: Math.round((s.revenue / total) * 100) })}, {t('admin.overview.orderCount', { count: s.orders })}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const toast = useToast();
  useTitle(t('admin.overview.title'));
  const [range, setRange] = useState(7);
  const { data, error, loading, reload } = useApi('/admin/analytics', { range });

  if (error) return <ErrorState message={error} onRetry={reload} />;

  const tickDay = (d) => formatDate(d, lang, { day: 'numeric', month: 'short' });
  const tot = data?.totals;

  return (
    <div>
      <AdminHeader title={t('admin.overview.title')}>
        <FilterTabs
          label={t('admin.overview.rangeLabel')}
          value={range}
          onChange={setRange}
          options={RANGES.map((r) => ({ value: r, label: t('admin.overview.range', { days: r }) }))}
        />
        <button
          type="button"
          onClick={() =>
            downloadFile('/admin/orders/export.csv', `taana-orders-${new Date().toISOString().slice(0, 10)}.csv`).catch((err) => toast.error(errorMessage(err)))
          }
          className="btn btn-outline"
        >
          <Download className="size-4" aria-hidden />
          {t('admin.overview.exportCsv')}
        </button>
      </AdminHeader>

      {loading && !data ? (
        <Spinner />
      ) : (
        <div className={`space-y-6 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi label={t('admin.overview.revenue')} value={formatINR(tot.revenue)}>
              <Delta now={tot.revenue} prev={tot.revenuePrev} days={range} />
            </Kpi>
            <Kpi label={t('admin.overview.orders')} value={formatNumber(tot.orders)}>
              <Delta now={tot.orders} prev={tot.ordersPrev} days={range} />
            </Kpi>
            <Kpi label={t('admin.overview.tryOns')} value={formatNumber(tot.tryOns)}>
              <Delta now={tot.tryOns} prev={tot.tryOnsPrev} days={range} />
            </Kpi>
            <Kpi label={t('admin.overview.aov')} value={formatINR(tot.avgOrderValue)} />
            <Kpi label={t('admin.overview.newUsers')} value={formatNumber(tot.newUsers)} />
            <Kpi label={t('admin.overview.paidPlans')} value={formatNumber(tot.activePaidPlans)} />
            <Kpi label={t('admin.overview.successRate')} value={data.tryOnHealth.successRate === null ? '–' : `${data.tryOnHealth.successRate}%`}>
              <p className="mt-1 text-xs text-taupe">{t('admin.overview.successDetail', { done: data.tryOnHealth.done, failed: data.tryOnHealth.failed })}</p>
            </Kpi>
            <Kpi label={t('admin.overview.activeUsers')} value={formatNumber(data.tryOnHealth.activeUsers)} />
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card title={t('admin.overview.tryOnsChart')}>
              <Legend
                items={[
                  { label: t('admin.overview.live'), color: CHART.live },
                  { label: t('admin.overview.photo'), color: CHART.photo },
                ]}
              />
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.series} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
                    <CartesianGrid vertical={false} stroke={CHART.grid} />
                    <XAxis dataKey="day" tickFormatter={tickDay} tick={{ fill: CHART.axis, fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={24} />
                    <YAxis allowDecimals={false} tick={{ fill: CHART.axis, fontSize: 12 }} axisLine={false} tickLine={false} />
                    <Tooltip content={<ChartTooltip lang={lang} />} cursor={{ fill: 'rgba(34,30,27,0.05)' }} />
                    <Bar dataKey="live" name={t('admin.overview.live')} stackId="t" fill={CHART.live} stroke={CHART.surface} strokeWidth={1} maxBarSize={28} />
                    <Bar dataKey="photo" name={t('admin.overview.photo')} stackId="t" fill={CHART.photo} stroke={CHART.surface} strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <DataTable
                lang={lang}
                rows={data.series}
                columns={[
                  { key: 'live', label: t('admin.overview.live') },
                  { key: 'photo', label: t('admin.overview.photo') },
                ]}
              />
            </Card>

            <Card title={t('admin.overview.revenueChart')}>
              <div className="mb-3 h-5" aria-hidden />
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.series} margin={{ top: 4, right: 4, bottom: 0, left: 8 }}>
                    <CartesianGrid vertical={false} stroke={CHART.grid} />
                    <XAxis dataKey="day" tickFormatter={tickDay} tick={{ fill: CHART.axis, fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={24} />
                    <YAxis
                      tickFormatter={(v) => (v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`)}
                      tick={{ fill: CHART.axis, fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<ChartTooltip lang={lang} money ordersLabel={t('admin.overview.orders')} />} cursor={{ fill: 'rgba(34,30,27,0.05)' }} />
                    <Bar dataKey="revenue" name={t('admin.overview.revenue')} fill={CHART.live} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <DataTable lang={lang} rows={data.series} columns={[{ key: 'revenue', label: t('admin.overview.revenue'), money: true }, { key: 'orders', label: t('admin.overview.orders') }]} />
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card title={t('admin.overview.payments')}>
              <PaymentSplit payments={data.payments} />
            </Card>
            <Card title={t('admin.overview.topSelling')}>
              {data.topSelling.length ? (
                <ol className="space-y-3">
                  {data.topSelling.map((d) => (
                    <li key={d.id} className="flex items-center gap-3">
                      <img src={assetUrl(d.image)} alt="" className="h-12 w-9 shrink-0 rounded-t-[999px] rounded-b object-cover" />
                      <div className="min-w-0 flex-1">
                        <Link to={`/product/${d.slug}`} className="block truncate text-sm hover:underline">
                          {d.name}
                        </Link>
                        <p className="text-xs tabular-nums text-taupe">{formatINR(d.revenue)}</p>
                      </div>
                      <span className="shrink-0 text-sm tabular-nums text-taupe">{t('admin.overview.sold', { count: d.sold })}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-taupe">{t('admin.overview.empty')}</p>
              )}
            </Card>
            <Card title={t('admin.overview.lowStock')}>
              <p className="-mt-1 mb-3 text-sm text-taupe">{t('admin.overview.lowStockHint', { n: data.lowStockThreshold })}</p>
              {data.lowStock.length ? (
                <ul className="space-y-3">
                  {data.lowStock.map((d) => (
                    <li key={d.id} className="flex items-center gap-3">
                      <img src={assetUrl(d.image)} alt="" className="h-12 w-9 shrink-0 rounded-t-[999px] rounded-b object-cover" />
                      <div className="min-w-0 flex-1">
                        <Link to={`/admin/products/${d.id}`} className="block truncate text-sm hover:underline">
                          {d.name}
                        </Link>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {d.sizes.map((s) => (
                            <Pill key={s.size} tone={s.stock === 0 ? 'sindoor' : 'gold'}>
                              {s.stock === 0 ? t('admin.overview.soldOut', { size: s.size }) : t('admin.overview.left', { size: s.size, count: s.stock })}
                            </Pill>
                          ))}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-taupe">{t('admin.overview.stocked')}</p>
              )}
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card title={t('admin.overview.topTried')} className="lg:col-span-1">
              {data.topTried.length ? (
                <ol className="space-y-3">
                  {data.topTried.map((d) => (
                    <li key={d.id} className="flex items-center gap-3">
                      <img src={assetUrl(d.image)} alt="" className="h-12 w-9 shrink-0 rounded-t-[999px] rounded-b object-cover" />
                      <Link to={`/product/${d.slug}`} className="min-w-0 flex-1 truncate text-sm hover:underline">
                        {d.name}
                      </Link>
                      <span className="shrink-0 text-sm tabular-nums text-taupe">{t('admin.overview.tries', { count: d.tries })}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-taupe">{t('admin.overview.empty')}</p>
              )}
            </Card>
            <Card title={t('admin.overview.engineMix')}>
              {data.engineMix.length ? (
                <BarList rows={data.engineMix.map((e) => ({ label: t(`gallery.engine.${e.engine}`), value: e.count }))} />
              ) : (
                <p className="text-sm text-taupe">{t('admin.overview.empty')}</p>
              )}
            </Card>
            <Card title={t('admin.overview.planMix')}>
              <BarList rows={data.planMix.map((p) => ({ label: t(`plans.names.${p.plan}`), value: p.count }))} />
              <h3 className="mb-3 mt-6 text-[15px] font-medium">{t('admin.overview.catalog')}</h3>
              <BarList rows={data.catalog.map((c) => ({ label: t(`admin.status.${c.status}`), value: c.count }))} />
            </Card>
          </div>

          <Card
            title={t('admin.overview.recentOrders')}
            action={
              <Link to="/admin/orders" className="link text-sm">
                {t('admin.overview.viewAll')}
              </Link>
            }
          >
            {data.recentOrders.length ? (
              <TableShell label={t('admin.overview.recentOrders')}>
                <thead>
                  <tr>
                    <th className={th}>{t('admin.orders.order')}</th>
                    <th className={th}>{t('admin.orders.customer')}</th>
                    <th className={th}>{t('admin.common.date')}</th>
                    <th className={th}>{t('admin.common.status')}</th>
                    <th className={`${th} text-right`}>{t('admin.orders.total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentOrders.map((o) => (
                    <tr key={o._id}>
                      <td className={`${td} font-medium`}>{o.number}</td>
                      <td className={td}>{o.user?.name ?? o.address?.fullName}</td>
                      <td className={td}>{formatDate(o.createdAt, lang)}</td>
                      <td className={td}>
                        <Pill tone={ORDER_STATUS_TONE[o.status]}>{t(`orders.status.${o.status}`)}</Pill>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{formatINR(o.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </TableShell>
            ) : (
              <p className="text-sm text-taupe">{t('admin.overview.empty')}</p>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
