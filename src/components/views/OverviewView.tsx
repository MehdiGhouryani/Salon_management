import React, { useMemo, useState } from 'react';
import { useAdmin } from '../../context/AdminContext';
import { useAdminDashboard, type DashboardTrendPoint } from '../../hooks/useAdminDashboard';
import type { Salon } from '../../types/admin';
import { formatCurrency, formatNumber, toPersianDigits } from '../../utils/formatters';
import { EmptyState } from '../ui/EmptyState';

type TimeRange = '7d' | '30d' | '12m';
const RANGE_LABEL: Record<TimeRange, string> = { '7d': '۷ روز', '30d': '۳۰ روز', '12m': '۱۲ ماه' };

const DEMO_SERIES: Record<TimeRange, Array<{ label: string; bookingValue: number; appointments: number }>> = {
  '7d': [
    { label: 'ش', bookingValue: 142000000, appointments: 38 },
    { label: 'ی', bookingValue: 168000000, appointments: 42 },
    { label: 'د', bookingValue: 155000000, appointments: 39 },
    { label: 'س', bookingValue: 189000000, appointments: 49 },
    { label: 'چ', bookingValue: 215000000, appointments: 56 },
    { label: 'پ', bookingValue: 278000000, appointments: 71 },
    { label: 'ج', bookingValue: 240000000, appointments: 63 },
  ],
  '30d': [
    { label: 'هفته ۱', bookingValue: 1100000000, appointments: 290 },
    { label: 'هفته ۲', bookingValue: 1350000000, appointments: 345 },
    { label: 'هفته ۳', bookingValue: 1520000000, appointments: 392 },
    { label: 'هفته ۴', bookingValue: 1840000000, appointments: 481 },
  ],
  '12m': [
    { label: 'فروردین', bookingValue: 4200000000, appointments: 1120 },
    { label: 'اردیبهشت', bookingValue: 4900000000, appointments: 1290 },
    { label: 'خرداد', bookingValue: 5300000000, appointments: 1380 },
    { label: 'تیر', bookingValue: 5800000000, appointments: 1510 },
    { label: 'مرداد', bookingValue: 6400000000, appointments: 1670 },
    { label: 'شهریور', bookingValue: 7100000000, appointments: 1890 },
    { label: 'مهر', bookingValue: 7850000000, appointments: 2040 },
    { label: 'آبان', bookingValue: 8400000000, appointments: 2210 },
  ],
};

const MetricCard: React.FC<{ label: string; value: string; description: string }> = ({ label, value, description }) => (
  <section className="min-w-0 rounded-2xl border border-border-default bg-surface px-4 py-4">
    <p className="text-xs text-text-muted">{label}</p>
    <p className="mt-1 truncate text-2xl font-semibold tabular-nums text-text-main">{value}</p>
    <p className="mt-1 text-[11px] leading-relaxed text-text-muted">{description}</p>
  </section>
);

function formatTrendLabel(point: DashboardTrendPoint, granularity: 'day' | 'month'): string {
  const date = new Date(`${point.date}T12:00:00`);
  return new Intl.DateTimeFormat('fa-IR', {
    timeZone: 'Asia/Tehran',
    ...(granularity === 'month' ? { month: 'short' as const } : { day: 'numeric' as const, month: 'short' as const }),
  }).format(date);
}

export const OverviewView: React.FC = () => {
  const { salons, users, setActiveTab, setInspectedSalon, isDemoMode } = useAdmin();
  const [range, setRange] = useState<TimeRange>('30d');
  const dashboard = useAdminDashboard(range, !isDemoMode);

  const demoPendingSalons = salons.filter((salon) => salon.status === 'pending');
  const demoActiveSalons = salons.filter((salon) => salon.status === 'active');
  const demoAppointments = salons.reduce((total, salon) => total + salon.totalAppointments, 0);
  const demoBookingValue = salons.reduce((total, salon) => total + salon.monthlyRevenue, 0);
  const demoStaff = salons.reduce((total, salon) => total + salon.activeStaffCount, 0);

  const platform = dashboard.data?.platform;
  const appointmentSummary = dashboard.data?.appointments;
  const supportTicketCounts = dashboard.data?.supportTickets;
  const smsDelivery = dashboard.data?.smsDelivery;
  const queue = isDemoMode
    ? { total: demoPendingSalons.length, items: demoPendingSalons.slice(0, 5) }
    : dashboard.data?.pendingQueue;

  const trendItems = useMemo(() => {
    if (isDemoMode) {
      return DEMO_SERIES[range].map((point) => ({
        date: point.label,
        totalAppointments: point.appointments,
        appointments: point.appointments,
        cancelled: 0,
        noShow: 0,
        bookingValue: point.bookingValue,
        collectedRevenue: 0,
      }));
    }
    return dashboard.data?.trend.items || [];
  }, [dashboard.data, isDemoMode, range]);

  const trendSummary = useMemo(() => {
    const totalAppointments = trendItems.reduce((sum, item) => sum + item.totalAppointments, 0);
    const validAppointments = trendItems.reduce((sum, item) => sum + item.appointments, 0);
    const cancelled = trendItems.reduce((sum, item) => sum + item.cancelled, 0);
    const noShow = trendItems.reduce((sum, item) => sum + item.noShow, 0);
    return {
      totalAppointments,
      validAppointments,
      cancelled,
      noShow,
      cancellationRate: totalAppointments > 0 ? (cancelled / totalAppointments) * 100 : 0,
    };
  }, [trendItems]);

  const maxTrendValue = Math.max(1, ...trendItems.flatMap((item) => [item.bookingValue, item.collectedRevenue]));
  const maxAppointmentCount = Math.max(1, ...trendItems.map((item) => item.appointments));

  const openSalonDetails = (salon: Salon) => {
    setInspectedSalon(salon);
    setActiveTab('businesses');
  };

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h2 className="text-base font-bold text-text-main">داشبورد مدیریت کل</h2>
        <p className="text-xs text-text-muted">نمای کلی وضعیت سالن‌ها، نوبت‌ها و عملکرد مالی پلتفرم</p>
      </header>

      {isDemoMode ? (
        <p className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] text-text-muted">
          پیش‌نمایش آزمایشی؛ تمام اعداد و نمودارهای این صفحه نمونه هستند و از داده زنده پلتفرم دریافت نشده‌اند.
        </p>
      ) : dashboard.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error)]">
          <span>{dashboard.error}</span>
          <button type="button" onClick={() => void dashboard.load()} disabled={dashboard.loading} className="font-semibold underline underline-offset-2 disabled:opacity-50">تلاش دوباره</button>
        </div>
      ) : dashboard.loading && !dashboard.data ? (
        <p role="status" aria-live="polite" className="rounded-xl border border-border-default bg-surface px-4 py-5 text-center text-xs text-text-muted">
          در حال دریافت آمار واقعی پلتفرم…
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="سالن‌های شبکه"
          value={isDemoMode ? formatNumber(salons.length) : platform ? formatNumber(platform.totalSalons) : '—'}
          description={isDemoMode
            ? `${toPersianDigits(demoActiveSalons.length)} فعال · ${toPersianDigits(demoPendingSalons.length)} در انتظار`
            : platform ? `${toPersianDigits(platform.activeSalons)} فعال · ${toPersianDigits(platform.pendingSalons)} در انتظار · ${toPersianDigits(platform.suspendedSalons)} تعلیق` : 'آمار در دست دریافت'}
        />
        <MetricCard
          label="کاربران"
          value={isDemoMode ? formatNumber(users.length) : platform ? formatNumber(platform.totalUsers) : '—'}
          description={isDemoMode ? 'داده‌های نمونه پیش‌نمایش' : 'کل حساب‌های ثبت‌شده در پلتفرم'}
        />
        <MetricCard
          label="نوبت‌ها"
          value={isDemoMode ? formatNumber(demoAppointments) : appointmentSummary ? formatNumber(appointmentSummary.totalAppointments) : '—'}
          description={isDemoMode
            ? 'جمع اعداد نمونه سالن‌ها'
            : appointmentSummary ? `${toPersianDigits(appointmentSummary.byStatus.completed)} تکمیل · ${toPersianDigits(appointmentSummary.byStatus.cancelled)} لغو · ${toPersianDigits(appointmentSummary.byStatus.noShow)} عدم مراجعه` : 'تفکیک وضعیت در دست دریافت'}
        />
        <MetricCard
          label="متخصصان فعال"
          value={isDemoMode ? formatNumber(demoStaff) : platform ? formatNumber(platform.activeStaffCount) : '—'}
          description={isDemoMode ? 'داده‌های نمونه پیش‌نمایش' : 'مجموع متخصصان فعال همه سالن‌ها'}
        />
      </div>

      <section aria-labelledby="overview-pending-title" className="rounded-2xl border border-border-default bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
          <div>
            <h3 id="overview-pending-title" className="text-sm font-semibold text-text-main">سالن‌های منتظر تصمیم</h3>
            <p className="mt-1 text-[11px] text-text-muted">
              {queue ? `${toPersianDigits(queue.total)} سالن در انتظار بررسی` : dashboard.loading ? 'در حال دریافت…' : 'آمار در دسترس نیست'}
            </p>
          </div>
          <button type="button" onClick={() => setActiveTab('businesses')} className="text-xs font-semibold text-text-main hover:underline">همه سالن‌ها</button>
        </div>

        {!isDemoMode && dashboard.error ? (
          <EmptyState className="mt-4" title="صف سالن‌ها دریافت نشد" description={dashboard.error} action={{ label: 'تلاش دوباره', onClick: () => void dashboard.load() }} />
        ) : !queue || queue.items.length === 0 ? (
          <EmptyState className="mt-4" title="سالن منتظر تصمیمی وجود ندارد" description="در حال حاضر موردی برای بررسی ثبت نشده است." />
        ) : (
          <ul className="divide-y divide-border-subtle">
            {queue.items.map((salon) => (
              <li key={salon.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-text-main">{salon.name}</p>
                  <p className="mt-1 text-xs text-text-muted">{salon.city} · مدیر: {salon.ownerName}</p>
                </div>
                <button
                  type="button"
                  onClick={() => openSalonDetails(salon as Salon)}
                  className="self-start rounded-lg border border-border-default px-3 py-1.5 text-xs font-semibold text-text-main transition-colors hover:bg-subsurface sm:self-center"
                >
                  بررسی جزئیات
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-[11px] text-text-muted">برای تأیید یا رد، جزئیات سالن را باز کنید؛ دلیل تغییر وضعیت در گزارش ممیزی ثبت می‌شود.</p>
      </section>

      <section aria-labelledby="overview-finance-title" className="rounded-2xl border border-border-default bg-surface p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 id="overview-finance-title" className="text-sm font-semibold text-text-main">خلاصه مالی ماه جاری</h3>
            <p className="mt-1 text-[11px] text-text-muted">ارزش نوبت‌ها با وجه تسویه‌شده یکسان نیست.</p>
          </div>
          <span className="text-[11px] text-text-muted">تقویم تهران</span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-subsurface px-4 py-3">
            <p className="text-xs text-text-muted">ارزش نوبت‌های ماه</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-text-main">
              {isDemoMode ? formatCurrency(demoBookingValue, 'toman') : appointmentSummary ? formatCurrency(appointmentSummary.bookingValueThisMonth, 'toman') : '—'}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">نوبت‌های معتبر؛ بدون لغوشده و عدم مراجعه</p>
          </div>
          <div className="rounded-xl bg-subsurface px-4 py-3">
            <p className="text-xs text-text-muted">مبالغ تسویه‌شده</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-text-main">
              {isDemoMode ? '—' : appointmentSummary ? formatCurrency(appointmentSummary.collectedRevenueThisMonth, 'toman') : '—'}
            </p>
            <p className="mt-1 text-[11px] text-text-muted">
              {isDemoMode ? 'تفکیک پرداخت در داده‌های نمونه موجود نیست' : 'نوبت تکمیل‌شده با وضعیت پرداخت تسویه‌شده'}
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="overview-trend-title" className="rounded-2xl border border-border-default bg-surface p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 border-b border-border-subtle pb-3 sm:flex-row sm:items-center">
          <div>
            <h3 id="overview-trend-title" className="text-sm font-semibold text-text-main">روند رزرو و عملکرد مالی</h3>
            <p className="mt-1 text-[11px] text-text-muted">
              {isDemoMode ? 'نمودار نمونه پیش‌نمایش' : dashboard.data ? `${toPersianDigits(dashboard.data.trend.startDate)} تا ${toPersianDigits(dashboard.data.trend.endDate)}` : 'آمار بر اساس تاریخ رزرو'}
            </p>
          </div>
          <div role="group" aria-label="بازه نمودار" className="flex items-center gap-1 rounded-lg border border-border-subtle bg-subsurface p-1 text-[11px]">
            {(['7d', '30d', '12m'] as TimeRange[]).map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={range === item}
                onClick={() => setRange(item)}
                disabled={!isDemoMode && dashboard.loading}
                className={`rounded-md px-2.5 py-1.5 transition-colors disabled:opacity-50 ${range === item ? 'bg-surface font-semibold text-text-main shadow-xs' : 'text-text-muted hover:text-text-main'}`}
              >
                {RANGE_LABEL[item]}
              </button>
            ))}
          </div>
        </div>

        {!isDemoMode && dashboard.error ? (
          <EmptyState className="mt-4" title="نمودار دریافت نشد" description="پس از برقراری ارتباط با سرور، دوباره تلاش کنید." action={{ label: 'تلاش دوباره', onClick: () => void dashboard.load() }} />
        ) : trendItems.length === 0 ? (
          <EmptyState className="mt-4" title="داده‌ای برای این بازه وجود ندارد" description="با ثبت نوبت‌های جدید، روند عملکرد در این بخش نمایش داده می‌شود." />
        ) : (
          <>
            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-lg bg-subsurface px-3 py-2">
                <p className="text-[11px] text-text-muted">کل نوبت‌های ثبت‌شده</p>
                <p className="mt-1 text-base font-semibold tabular-nums text-text-main">{formatNumber(trendSummary.totalAppointments)}</p>
              </div>
              <div className="rounded-lg bg-subsurface px-3 py-2">
                <p className="text-[11px] text-text-muted">نرخ لغو</p>
                <p className="mt-1 text-base font-semibold tabular-nums text-text-main">{toPersianDigits(`${trendSummary.cancellationRate.toFixed(1)}٪`)}</p>
                <p className="text-[10px] text-text-muted">لغو ÷ کل نوبت‌های ثبت‌شده</p>
              </div>
              <div className="rounded-lg bg-subsurface px-3 py-2">
                <p className="text-[11px] text-text-muted">عدم مراجعه</p>
                <p className="mt-1 text-base font-semibold tabular-nums text-text-main">{formatNumber(trendSummary.noShow)}</p>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-4 text-[11px] text-text-muted">
              <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-brand" /> ارزش نوبت</span>
              {!isDemoMode && <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-emerald-500" /> تسویه‌شده</span>}
            </div>
            <div className="mt-3 overflow-x-auto" dir="ltr">
              <div className={`flex h-44 items-end gap-2 pb-1 ${trendItems.length > 12 ? 'min-w-[760px]' : 'min-w-0'}`}>
                {trendItems.map((point, index) => {
                  const showLabel = trendItems.length <= 12 || index === 0 || index === trendItems.length - 1 || index % 5 === 0;
                  const bookingHeight = point.bookingValue > 0 ? Math.max(3, (point.bookingValue / maxTrendValue) * 118) : 0;
                  const collectedHeight = !isDemoMode && point.collectedRevenue > 0 ? Math.max(3, (point.collectedRevenue / maxTrendValue) * 118) : 0;
                  return (
                    <div key={`${point.date}-${index}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                      <div className="flex h-[124px] w-full items-end justify-center gap-0.5" title={`${formatCurrency(point.bookingValue, 'toman')} ارزش نوبت · ${formatNumber(point.appointments)} نوبت`}>
                        <div className="w-1/2 max-w-5 rounded-t-sm bg-brand/80 transition-[height]" style={{ height: `${bookingHeight}px` }} />
                        {!isDemoMode && <div className="w-1/2 max-w-5 rounded-t-sm bg-emerald-500/80 transition-[height]" style={{ height: `${collectedHeight}px` }} />}
                      </div>
                      <span className="h-4 whitespace-nowrap text-[9px] text-text-muted">{showLabel ? (isDemoMode ? point.date : formatTrendLabel(point, dashboard.data?.trend.granularity || 'day')) : ''}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="mt-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-text-muted">نوبت‌های معتبر به تفکیک بازه</p>
                <p className="text-[11px] tabular-nums text-text-muted">{formatNumber(trendSummary.validAppointments)} نوبت</p>
              </div>
              <div className="mt-2 flex h-12 items-end gap-2 overflow-x-auto" dir="ltr" role="img" aria-label="نمودار تعداد نوبت‌های معتبر در بازه انتخاب‌شده">
                <div className={`flex h-full items-end gap-2 ${trendItems.length > 12 ? 'min-w-[760px]' : 'min-w-0 w-full'}`}>
                  {trendItems.map((point, index) => {
                    const showLabel = trendItems.length <= 12 || index === 0 || index === trendItems.length - 1 || index % 5 === 0;
                    const height = point.appointments > 0 ? Math.max(3, (point.appointments / maxAppointmentCount) * 30) : 0;
                    return (
                      <div key={`count-${point.date}-${index}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${formatNumber(point.appointments)} نوبت معتبر`}>
                        <div className="w-full max-w-5 rounded-t-sm bg-brand/60" style={{ height: `${height}px` }} />
                        <span className="h-3 whitespace-nowrap text-[8px] text-text-muted">{showLabel ? (isDemoMode ? point.date : formatTrendLabel(point, dashboard.data?.trend.granularity || 'day')) : ''}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            {isDemoMode && <p className="mt-2 text-[10px] text-text-muted">این نمودار فقط برای نمایش چیدمان است و مبنای گزارش‌گیری نیست.</p>}
          </>
        )}
      </section>

      {!isDemoMode && (
        <section aria-labelledby="overview-operations-title" className="rounded-2xl border border-border-default bg-surface p-4 sm:p-5">
          <div className="border-b border-border-subtle pb-3">
            <h3 id="overview-operations-title" className="text-sm font-semibold text-text-main">وضعیت پشتیبانی و پیامک</h3>
            <p className="mt-1 text-[11px] text-text-muted">آمار تیکت‌ها و تلاش‌های ارسال OTP در ۳۰ روز اخیر</p>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-subsurface px-4 py-3">
              <p className="text-xs text-text-muted">تیکت‌های فعال (باز + در حال پیگیری)</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums text-text-main">
                {supportTicketCounts ? formatNumber(supportTicketCounts.open + supportTicketCounts.inProgress) : '—'}
              </p>
              <p className="mt-1 text-[11px] text-text-muted">
                {supportTicketCounts
                  ? toPersianDigits(supportTicketCounts.open) + ' باز · ' + toPersianDigits(supportTicketCounts.inProgress) + ' در حال پیگیری'
                  : 'آمار در دست دریافت'}
              </p>
              <p className="mt-1 text-[11px] text-text-muted">
                {supportTicketCounts
                  ? toPersianDigits(supportTicketCounts.resolved) + ' حل‌شده · ' + toPersianDigits(supportTicketCounts.closed) + ' بسته'
                  : '—'}
              </p>
            </div>
            <div className="rounded-xl bg-subsurface px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-text-main">تلاش‌های ارسال OTP</p>
                <span className="text-[10px] text-text-muted">۳۰ روز اخیر</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-[11px] text-text-muted">پذیرفته‌شده توسط درگاه</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-text-main">{smsDelivery ? formatNumber(smsDelivery.accepted) : '—'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-text-muted">ناموفق</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-text-main">{smsDelivery ? formatNumber(smsDelivery.failed) : '—'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-text-muted">نتیجه ثبت‌نشده</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-text-main">{smsDelivery ? formatNumber(smsDelivery.pending) : '—'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-text-muted">کل تلاش‌ها</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums text-text-main">{smsDelivery ? formatNumber(smsDelivery.total) : '—'}</p>
                </div>
              </div>
              <p className="mt-3 text-[10px] leading-relaxed text-text-muted">
                پذیرش درگاه به معنی تحویل قطعی به گوشی نیست. نتیجه ثبت‌نشده معمولاً یعنی فرایند پیش از ذخیره پاسخ متوقف شده؛ این عدد صف ارسال فعال نیست.
              </p>
            </div>
          </div>
        </section>
      )}


    </div>
  );
};
