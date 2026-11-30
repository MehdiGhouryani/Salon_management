import React, { useState } from 'react';
import { useAdmin } from '../../context/AdminContext';
import { useAdminOps } from '../../hooks/useAdminOps';
import type { Salon } from '../../types/admin';
import { toPersianDigits, formatCurrency, formatNumber } from '../../utils/formatters';
import { EmptyState } from '../ui/EmptyState';

type TimeRange = '7d' | '30d' | '12m';

interface ChartPoint {
  label: string;
  revenue: number;
  bookings: number;
}

// Sample series for the demo only. Production shows a "not connected" state instead of these numbers.
const SAMPLE_SERIES: Record<TimeRange, ChartPoint[]> = {
  '7d': [
    { label: 'شنبه', revenue: 142000000, bookings: 380 },
    { label: 'یکشنبه', revenue: 168000000, bookings: 420 },
    { label: 'دوشنبه', revenue: 155000000, bookings: 395 },
    { label: 'سه‌شنبه', revenue: 189000000, bookings: 490 },
    { label: 'چهارشنبه', revenue: 215000000, bookings: 560 },
    { label: 'پنج‌شنبه', revenue: 278000000, bookings: 710 },
    { label: 'جمعه', revenue: 240000000, bookings: 630 },
  ],
  '30d': [
    { label: 'هفته ۱', revenue: 1100000000, bookings: 2900 },
    { label: 'هفته ۲', revenue: 1350000000, bookings: 3450 },
    { label: 'هفته ۳', revenue: 1520000000, bookings: 3920 },
    { label: 'هفته ۴', revenue: 1840000000, bookings: 4810 },
  ],
  '12m': [
    { label: 'فروردین', revenue: 4200000000, bookings: 11200 },
    { label: 'اردیبهشت', revenue: 4900000000, bookings: 12900 },
    { label: 'خرداد', revenue: 5300000000, bookings: 13800 },
    { label: 'تیر', revenue: 5800000000, bookings: 15100 },
    { label: 'مرداد', revenue: 6400000000, bookings: 16700 },
    { label: 'شهریور', revenue: 7100000000, bookings: 18900 },
    { label: 'مهر', revenue: 7850000000, bookings: 20400 },
    { label: 'آبان', revenue: 8400000000, bookings: 22100 },
  ],
};

const RANGE_LABEL: Record<TimeRange, string> = { '7d': '۷ روز اخیر', '30d': '۳۰ روزه', '12m': 'سالانه' };

const PLOT_HEIGHT = 192; // px
const AXIS_HEIGHT = 24; // px, room for the period labels

/** Short Persian axis label: 0, ۱ میلیارد, ۲۵۰ میلیون. */
const axisLabel = (value: number): string => {
  if (value === 0) return '۰';
  if (value >= 1e9) {
    const n = (value / 1e9).toLocaleString('en-US', { maximumFractionDigits: 1 }).replace('.', '٫');
    return `${toPersianDigits(n)} میلیارد`;
  }
  return `${toPersianDigits(Math.round(value / 1e6).toLocaleString('en-US'))} میلیون`;
};

/** The smallest round number at or above the maximum, so the top tick sits above the tallest bar. */
const roundedAxisMax = (value: number): number => {
  if (value <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / unit) * unit;
};

export const OverviewView: React.FC = () => {
  const {
    salons,
    messages,
    tickets,
    metrics,
    approveSalon,
    addToast,
    setActiveTab,
    setInspectedSalon,
    isDemoMode,
  } = useAdmin();

  // Phase 13: production KPIs come from /api/admin/stats (server-derived).
  const [timeRange, setTimeRange] = useState<TimeRange>('30d');
  const adminOps = useAdminOps(!isDemoMode);
  const platform = adminOps.stats;

  const demoActiveSalons = salons.filter((salon) => salon.status === 'active');
  const demoPendingSalons = salons.filter((salon) => salon.status === 'pending');
  const demoTrialSalons = salons.filter((salon) => salon.status === 'trial');

  // Production uses only API-backed data; the Context arrays remain Demo fixtures.
  const pendingSalons = isDemoMode
    ? demoPendingSalons
    : adminOps.salons.filter((salon) => salon.status === 'pending');
  const totalSalonCount = isDemoMode ? salons.length : platform?.totalSalons ?? null;
  const activeSalonCount = isDemoMode ? demoActiveSalons.length : platform?.activeSalons ?? null;
  const pendingSalonCount = isDemoMode ? demoPendingSalons.length : platform?.pendingSalons ?? null;
  const totalAppointments = isDemoMode
    ? salons.reduce((acc, salon) => acc + salon.totalAppointments, 0)
    : platform?.totalAppointments ?? null;
  const totalMonthlyRevenue = isDemoMode
    ? salons.reduce((acc, salon) => acc + salon.monthlyRevenue, 0)
    : platform?.monthlyRevenue ?? null;
  const totalStaff = isDemoMode
    ? salons.reduce((acc, salon) => acc + salon.activeStaffCount, 0)
    : platform?.activeStaffCount ?? null;

  const deliveredMessages = isDemoMode ? messages.filter((message) => message.status === 'delivered').length : null;
  const failedMessages = isDemoMode ? messages.filter((message) => message.status === 'failed' || message.status === 'retrying').length : null;
  const openTickets = isDemoMode ? tickets.filter((ticket) => ticket.status === 'open' || ticket.status === 'in_progress').length : null;

  const approvePendingSalon = async (salonId: string) => {
    if (isDemoMode) {
      await approveSalon(salonId);
      return;
    }
    const succeeded = await adminOps.changeSalonStatus(
      salonId,
      'active',
      'تأیید مدارک و فعال‌سازی سالن از نمای کلی مدیریت'
    );
    if (succeeded) {
      addToast({ type: 'success', title: 'سالن تأیید و فعال شد' });
    }
  };

  const retryOverview = () => {
    void adminOps.loadStats();
    void adminOps.loadSalons();
  };

  const points = SAMPLE_SERIES[timeRange];
  const axisMax = roundedAxisMax(Math.max(...points.map((p) => p.revenue)));
  const ticks = [0, axisMax / 2, axisMax];
  const latest = points[points.length - 1];

  return (
    <div className="space-y-6">
      {/* The one finding of the screen: what is waiting for a decision. */}
      {!isDemoMode && (adminOps.error || adminOps.salonsError) && (
        <div role="alert" className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error)] flex flex-wrap items-center justify-between gap-3">
          <span>{adminOps.error || adminOps.salonsError}</span>
          <button type="button" onClick={retryOverview} className="font-semibold underline underline-offset-2">تلاش دوباره</button>
        </div>
      )}

      <p className="text-sm text-text-muted">
        {isDemoMode
          ? demoPendingSalons.length > 0
            ? `${toPersianDigits(demoPendingSalons.length)} سالن منتظر تأیید مدارک است. تا تأیید، پیامک فعال‌سازی ارسال نمی‌شود.`
            : `هیچ سالنی منتظر تأیید نیست. ${toPersianDigits(demoActiveSalons.length)} سالن فعال در شبکه است.`
          : platform
            ? pendingSalonCount
              ? `${toPersianDigits(pendingSalonCount)} سالن منتظر تصمیم است؛ ${toPersianDigits(activeSalonCount || 0)} سالن فعال در شبکه است.`
              : `هیچ سالن منتظر تصمیم نیست؛ ${toPersianDigits(activeSalonCount || 0)} سالن فعال در شبکه است.`
            : 'در حال دریافت آمار واقعی پلتفرم…'}
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* The largest block answers the question: which salons need a decision. */}
        <section
          aria-labelledby="overview-queue-title"
          className="lg:col-span-2 rounded-2xl border border-border-default bg-surface p-5"
        >
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-border-subtle">
            <h2 id="overview-queue-title" className="text-sm font-semibold text-text-main">
              سالن‌های منتظر تصمیم
            </h2>
            <div className="flex items-center gap-3 text-xs text-text-muted tabular-nums">
              <span>{toPersianDigits(pendingSalonCount ?? pendingSalons.length)} مورد</span>
              {(isDemoMode ? salons.length : totalSalonCount || 0) > 0 && (
                <button
                  onClick={() => setActiveTab('businesses')}
                  className="font-semibold text-text-main hover:underline cursor-pointer"
                >
                  همه‌ی سالن‌ها
                </button>
              )}
            </div>
          </div>

          {!isDemoMode && adminOps.salonsLoading && pendingSalons.length === 0 ? (
            <p role="status" aria-live="polite" className="py-8 text-center text-xs text-text-muted">در حال دریافت فهرست سالن‌های منتظر تصمیم…</p>
          ) : !isDemoMode && adminOps.salonsError && pendingSalons.length === 0 ? (
            <EmptyState
              className="mt-4"
              title="فهرست سالن‌های منتظر تصمیم دریافت نشد"
              description={adminOps.salonsError}
              action={{ label: 'تلاش دوباره', onClick: retryOverview }}
            />
          ) : pendingSalons.length === 0 ? (
            <EmptyState
              className="mt-4"
              title="هیچ سالنی منتظر تأیید نیست"
              description="وقتی سالنی مدارک خود را بفرستد، اینجا نمایش داده می‌شود."
            />
          ) : (
            <>
              <ul className="divide-y divide-border-subtle">
                {pendingSalons.map((salon) => (
                  <li key={salon.id} className="py-4 flex flex-col sm:flex-row sm:items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-text-main">{salon.name}</h3>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-status-warning">
                          در انتظار
                        </span>
                      </div>
                      <p className="text-xs text-text-muted mt-1">
                        {salon.city} · مدیر: {salon.ownerName}
                      </p>
                      <p className="text-xs text-text-secondary mt-2 leading-relaxed">
                        {isDemoMode && 'notes' in salon && salon.notes ? salon.notes : 'در انتظار بررسی و تأیید مدیر پلتفرم.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          setActiveTab('businesses');
                          if (isDemoMode) setInspectedSalon(salon as Salon);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-text-muted hover:text-text-main cursor-pointer transition-colors"
                      >
                        جزئیات
                      </button>
                      <button
                        onClick={() => void approvePendingSalon(salon.id)}
                        className="px-3 py-1.5 text-xs font-semibold text-text-main border border-border-strong rounded-lg hover:bg-subsurface cursor-pointer transition-colors"
                      >
                        تأیید سالن
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="pt-3 mt-1 border-t border-border-subtle text-xs text-text-muted leading-relaxed">
                با تأیید هر سالن، پیامک فعال‌سازی به مدیر سالن ارسال و آدرس اختصاصی وب‌سایت سالن فعال می‌شود.
              </p>
            </>
          )}
        </section>

        {/* Numbers of the network: one container split by hairlines, label above value, no icons. */}
        <section
          aria-labelledby="overview-numbers-title"
          className="rounded-2xl border border-border-default bg-surface"
        >
          <h2 id="overview-numbers-title" className="sr-only">
            اعداد شبکه
          </h2>
          <dl className="divide-y divide-border-subtle">
            <div className="px-5 py-4">
              <dt className="text-xs text-text-muted">سالن‌های شبکه</dt>
              <dd className="mt-1 text-2xl font-semibold text-text-main tabular-nums">
                {totalSalonCount === null ? '—' : toPersianDigits(totalSalonCount)}
              </dd>
              <dd className="mt-1 text-xs text-text-muted tabular-nums">
                {activeSalonCount === null ? 'در حال دریافت…' : `${toPersianDigits(activeSalonCount)} فعال · ${toPersianDigits(pendingSalonCount ?? 0)} در انتظار`}
                {isDemoMode && ` · ${toPersianDigits(demoTrialSalons.length)} آزمایشی`}
              </dd>
            </div>
            <div className="px-5 py-4">
              <dt className="text-xs text-text-muted">گردش ماهانه‌ی سالن‌ها</dt>
              <dd className="mt-1 text-2xl font-semibold text-text-main tabular-nums whitespace-nowrap">
                {totalMonthlyRevenue === null ? '—' : formatCurrency(totalMonthlyRevenue, 'toman')}
              </dd>
              {!isDemoMode && <dd className="mt-1 text-xs text-text-muted">گزارش درآمد ماه جاری بر اساس رزروهای تأیید/تکمیل‌شده و تاریخ تهران.</dd>}
            </div>
            <div className="px-5 py-4">
              <dt className="text-xs text-text-muted">نوبت‌های رزرو شده</dt>
              <dd className="mt-1 text-2xl font-semibold text-text-main tabular-nums">
                {totalAppointments === null ? '—' : formatNumber(totalAppointments)}
              </dd>
              <dd className="mt-1 text-xs text-text-muted tabular-nums">
                {totalStaff === null ? 'تعداد متخصصان فعال در تمام سالن‌ها.' : `${toPersianDigits(totalStaff)} متخصص فعال`}
              </dd>
            </div>
            {isDemoMode ? (
              <div className="px-5 py-4">
                <dt className="text-xs text-text-muted">پیامک‌های تحویل‌شده</dt>
                <dd className="mt-1 text-2xl font-semibold text-text-main tabular-nums">{toPersianDigits(deliveredMessages || 0)}</dd>
                <dd className="mt-1 text-xs text-text-muted tabular-nums">
                  {toPersianDigits(failedMessages || 0)} باز ارسال · {toPersianDigits(openTickets || 0)} تیکت باز
                </dd>
              </div>
            ) : (
              <div className="px-5 py-4">
                <dt className="text-xs text-text-muted">گزارش پیامک و پشتیبانی</dt>
                <dd className="mt-1 text-sm font-semibold text-text-main">دادهٔ تجمیعی متصل نیست</dd>
                <dd className="mt-1 text-xs text-text-muted">صف تحویل پیامک و تعداد تیکت‌ها از این داشبورد خوانده نمی‌شود.</dd>
              </div>
            )}
          </dl>
        </section>
      </div>

      {/* Revenue and bookings over time: one hue, real axis, no legend for a single series. */}
      <section aria-labelledby="overview-chart-title" className="rounded-2xl border border-border-default bg-surface p-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-border-subtle">
          <div className="min-w-0">
            <h2 id="overview-chart-title" className="text-sm font-semibold text-text-main">
              گردش مالی و نوبت‌ها
            </h2>
            {isDemoMode ? (
              <p className="text-xs text-text-muted mt-1 tabular-nums">
                آخرین دوره: {formatCurrency(latest.revenue, 'toman')} و {formatNumber(latest.bookings)} نوبت. این اعداد نمونه‌اند و از سرور نیامده‌اند.
              </p>
            ) : (
              <p className="text-xs text-text-muted mt-1">گزارش گردش مالی هنوز به سرور وصل نشده است.</p>
            )}
          </div>

          {isDemoMode && (
            <div role="group" aria-label="بازه‌ی زمانی" className="flex items-center p-1 bg-subsurface border border-border-subtle rounded-xl text-xs shrink-0">
              {(['7d', '30d', '12m'] as TimeRange[]).map((range) => (
                <button
                  key={range}
                  aria-pressed={timeRange === range}
                  onClick={() => setTimeRange(range)}
                  className={`px-3 py-1 rounded-lg cursor-pointer transition-colors ${
                    timeRange === range ? 'bg-surface text-text-main font-semibold' : 'text-text-muted hover:text-text-main'
                  }`}
                >
                  {RANGE_LABEL[range]}
                </button>
              ))}
            </div>
          )}
        </div>

        {isDemoMode ? (
          <div className="pt-5">
            <div className="relative" style={{ height: PLOT_HEIGHT + AXIS_HEIGHT }}>
              {ticks.map((tick) => (
                <React.Fragment key={tick}>
                  <div
                    className="absolute left-0 right-12 border-t border-dashed border-border-subtle"
                    style={{ bottom: AXIS_HEIGHT + (tick / axisMax) * PLOT_HEIGHT }}
                  />
                  <span
                    className="absolute right-0 -translate-y-1/2 text-[11px] text-text-muted tabular-nums"
                    style={{ bottom: AXIS_HEIGHT + (tick / axisMax) * PLOT_HEIGHT }}
                  >
                    {axisLabel(tick)}
                  </span>
                </React.Fragment>
              ))}

              <div
                className="absolute left-0 right-12 flex items-end gap-3 sm:gap-5"
                style={{ bottom: AXIS_HEIGHT, height: PLOT_HEIGHT }}
              >
                {points.map((point) => (
                  <div key={point.label} className="flex-1 h-full flex items-end justify-center">
                    <div
                      className="w-full max-w-[40px] bg-brand rounded-t-md transition-[height] duration-300"
                      style={{ height: `${Math.max(3, (point.revenue / axisMax) * 100)}%` }}
                      title={`${point.label}: ${formatCurrency(point.revenue, 'toman')} · ${formatNumber(point.bookings)} نوبت`}
                    />
                  </div>
                ))}
              </div>

              <div className="absolute left-0 right-12 bottom-0 flex gap-3 sm:gap-5">
                {points.map((point) => (
                  <span key={point.label} className="flex-1 text-center text-[11px] text-text-muted truncate">
                    {point.label}
                  </span>
                ))}
              </div>
            </div>
            <p className="mt-4 text-xs text-text-muted tabular-nums">
              تأخیر پاسخ سرور: {toPersianDigits(metrics.avgResponseTimeMs)} میلی‌ثانیه
            </p>
          </div>
        ) : (
          <EmptyState
            className="mt-5"
            title="نمودار گردش مالی هنوز وصل نشده است"
            description="پس از اتصال گزارش‌های سرور، روند گردش و نوبت‌ها اینجا نمایش داده می‌شود."
          />
        )}
      </section>
    </div>
  );
};
