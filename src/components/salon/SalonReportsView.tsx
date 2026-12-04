import React, { useEffect, useState } from 'react';
import { Button } from '../ui/Button';
import { PageTitle } from './PageTitle';
import { formatNumber, shortDate } from '../../utils/formatters';
import { Download } from 'lucide-react';
import { exportToCsv } from '../../utils/formatters';
import { buildSalonOperationsReportExportRows } from '../../utils/salonOperationsReportExport';
import type { SalonOperationsReport } from '../../hooks/useSalonOps';

interface SalonReportsViewProps {
  onBack: () => void;
  onLoadReport: (from: string, to: string) => Promise<SalonOperationsReport>;
}

function getTehranTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
}

function getDefaultRange(): { from: string; to: string } {
  const to = getTehranTodayIso();
  const start = new Date(to + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - 29);
  return { from: start.toISOString().slice(0, 10), to };
}

const Metric: React.FC<{ label: string; value: string; detail?: string; lead?: boolean }> = ({
  label,
  value,
  detail,
  lead = false,
}) => (
  <div className="min-w-0 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
    <div className="text-xs text-[var(--text-secondary)]">{label}</div>
    <div className={lead ? 'mt-2 text-xl font-bold tabular-nums text-[var(--text-primary)]' : 'mt-2 text-lg font-semibold tabular-nums text-[var(--text-primary)]'}>
      {value}
    </div>
    {detail && <div className="mt-1 text-xs text-[var(--text-muted)]">{detail}</div>}
  </div>
);

export const SalonReportsView: React.FC<SalonReportsViewProps> = ({ onBack, onLoadReport }) => {
  const [initialRange] = useState(getDefaultRange);
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [appliedRange, setAppliedRange] = useState(initialRange);
  const [report, setReport] = useState<SalonOperationsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    onLoadReport(appliedRange.from, appliedRange.to)
      .then((result) => {
        if (active) setReport(result);
      })
      .catch((err: unknown) => {
        if (active) {
          setReport(null);
          setError(err instanceof Error ? err.message : 'دریافت گزارش ناموفق بود.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [appliedRange, onLoadReport]);

  const rangeDays = (Date.parse(to) - Date.parse(from)) / 86400000;
  const validRange = Boolean(from && to && rangeDays >= 0 && rangeDays <= 365);
  const applyRange = () => {
    if (validRange) setAppliedRange({ from, to });
  };

  const exportReport = () => {
    if (!report || loading) return;
    exportToCsv(
      `salon-operations-${report.range.from}-${report.range.to}`,
      buildSalonOperationsReportExportRows(report)
    );
  };

  const summary = report?.summary;
  return (
    <div>
      <PageTitle
        title="گزارش عملکرد"
        meta={report ? shortDate(report.range.from) + ' تا ' + shortDate(report.range.to) : 'گزارش مالی و نوبت‌ها'}
        sub="گزارش بر اساس تاریخ نوبت‌ها؛ درآمد وصول‌شده از پرداخت‌های حضوریِ ثبت‌شده محاسبه می‌شود."
        action={
          <Button variant="outline" size="md" onClick={onBack}>
            بازگشت
          </Button>
        }
      />

      <section className="mb-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">از تاریخ</span>
            <input
              type="date"
              dir="ltr"
              value={from}
              max={to || undefined}
              onChange={(event) => setFrom(event.target.value)}
              className="h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">تا تاریخ</span>
            <input
              type="date"
              dir="ltr"
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
              className="h-10 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--text-primary)]"
            />
          </label>
          <Button
            size="md"
            onClick={applyRange}
            disabled={!validRange || loading}
            isLoading={loading}
          >
            نمایش گزارش
          </Button>
        </div>
        {!validRange && (
          <p className="mt-2 text-xs text-[var(--status-error)]" role="alert">
            بازه معتبر باید حداکثر ۳۶۶ روز باشد.
          </p>
        )}
      </section>

      {loading && (
        <p className="py-8 text-center text-sm text-[var(--text-secondary)]" role="status">
          در حال محاسبه گزارش از اطلاعات ثبت‌شده…
        </p>
      )}
      {!loading && error && (
        <div className="rounded-xl border border-[var(--status-error)] p-4 text-sm text-[var(--status-error)]" role="alert">
          {error}
        </div>
      )}
      {!loading && !error && summary && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Metric label="کل نوبت‌ها" value={formatNumber(summary.totalAppointments)} detail="در بازه انتخاب‌شده" />
            <Metric label="درآمد وصول‌شده" value={formatNumber(summary.collectedRevenue)} detail="تومان" lead />
            <Metric label="در انتظار تسویه" value={formatNumber(summary.pendingCollectionRevenue)} detail="تومان" />
            <Metric
              label="لغو و عدم مراجعه"
              value={formatNumber(summary.cancelledCount + summary.noShowCount)}
              detail={summary.cancelledCount + ' لغو · ' + summary.noShowCount + ' عدم مراجعه'}
            />
          </div>

          <section className="mt-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">وضعیت نوبت‌ها</h2>
            <div className="mt-3 grid grid-cols-2 gap-y-3 text-sm sm:grid-cols-5">
              <div><div className="text-xs text-[var(--text-muted)]">نیازمند تأیید</div><div className="mt-1 font-semibold tabular-nums">{formatNumber(summary.pendingCount)}</div></div>
              <div><div className="text-xs text-[var(--text-muted)]">در انتظار تسویه</div><div className="mt-1 font-semibold tabular-nums">{formatNumber(summary.confirmedCount)}</div></div>
              <div><div className="text-xs text-[var(--text-muted)]">تکمیل‌شده</div><div className="mt-1 font-semibold tabular-nums">{formatNumber(summary.completedCount)}</div></div>
              <div><div className="text-xs text-[var(--text-muted)]">لغوشده</div><div className="mt-1 font-semibold tabular-nums">{formatNumber(summary.cancelledCount)}</div></div>
              <div><div className="text-xs text-[var(--text-muted)]">عدم مراجعه</div><div className="mt-1 font-semibold tabular-nums">{formatNumber(summary.noShowCount)}</div></div>
            </div>
            <div className="mt-4 border-t border-[var(--border-subtle)] pt-3 text-xs leading-6 text-[var(--text-secondary)]">
              ارزش نوبت‌های لغوشده: {formatNumber(summary.cancelledBookingValue)} تومان
              <span className="mx-2">·</span>
              ارزش نوبت‌های عدم مراجعه: {formatNumber(summary.noShowBookingValue)} تومان
              <p className="mt-1 text-[var(--text-muted)]">این دو مبلغ درآمد محسوب نمی‌شوند و جدا از مبلغ وصول‌شده نمایش داده شده‌اند.</p>
            </div>
          </section>

          <section className="mt-5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">عملکرد متخصص‌ها</h2>
                <p className="mt-1 text-xs text-[var(--text-muted)]">مقایسه بر اساس نوبت‌های ثبت‌شده و مبلغ وصول‌شده</p>
              </div>
              <Button
                variant="outline"
                size="md"
                onClick={exportReport}
                disabled={!report || loading}
                leftIcon={<Download size={16} />}
                aria-label="دانلود فایل CSV گزارش کامل"
              >
                دانلود CSV
              </Button>
            </div>
            {report.staff.length === 0 ? (
              <p className="p-5 text-center text-sm text-[var(--text-muted)]">در این بازه نوبتی ثبت نشده است.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {report.staff.map((member) => (
                  <div key={member.staffId} className="grid grid-cols-2 gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1.3fr)_0.7fr_1fr_1fr] sm:items-center">
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                      <div className="truncate text-sm font-semibold text-[var(--text-primary)]">{member.staffName}</div>
                      <div className="mt-1 text-xs text-[var(--text-muted)]">
                        {formatNumber(member.totalAppointments)} نوبت · {formatNumber(member.completedCount)} تکمیل‌شده
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">وصول‌شده</div>
                      <div className="mt-1 text-sm font-semibold tabular-nums">{formatNumber(member.collectedRevenue)} تومان</div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">در انتظار تسویه</div>
                      <div className="mt-1 text-sm tabular-nums">{formatNumber(member.pendingCollectionRevenue)} تومان</div>
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">لغو / عدم مراجعه</div>
                      <div className="mt-1 text-sm tabular-nums">{formatNumber(member.cancelledCount)} / {formatNumber(member.noShowCount)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
