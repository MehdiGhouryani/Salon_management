import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Database,
  Cpu,
  HardDrive,
  Zap,
  Play,
  Terminal,
} from 'lucide-react';
import { useAdmin } from '../../context/AdminContext';
import { toPersianDigits } from '../../utils/formatters';
import { api, ApiError } from '../../api/client';

interface OperationsMetricsResponse {
  success: boolean;
  checkedAt: string;
  process: {
    uptimeSeconds: number;
    nodeVersion: string;
    memoryBytes: { rss: number; heapUsed: number; heapTotal: number; external: number };
  };
  system: {
    platform: string;
    architecture: string;
    uptimeSeconds: number;
    memoryBytes: { total: number; free: number };
    loadAverage: number[];
  };
  database: { status: 'connected' | 'unreachable' | 'not_configured'; latencyMs: number | null };
}

const formatMegabytes = (bytes: number): string =>
  `${toPersianDigits(Math.round(bytes / (1024 * 1024)))} مگابایت`;

const formatUptime = (seconds: number): string => {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  return [
    days > 0 ? `${toPersianDigits(days)} روز` : '',
    hours > 0 ? `${toPersianDigits(hours)} ساعت` : '',
    `${toPersianDigits(minutes)} دقیقه`,
  ].filter(Boolean).join(' و ');
};

export const OperationsView: React.FC = () => {
  const { metrics, isDemoMode, runSystemDiagnostic } = useAdmin();
  const [logFilter, setLogFilter] = useState<'all' | 'error' | 'cron'>('all');
  const [serverMetrics, setServerMetrics] = useState<OperationsMetricsResponse | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsError, setMetricsError] = useState('');

  const loadServerMetrics = useCallback(async () => {
    setMetricsLoading(true);
    setMetricsError('');
    try {
      const data = await api.get<OperationsMetricsResponse>('/api/admin/operations/metrics');
      setServerMetrics(data);
    } catch (err) {
      setMetricsError(err instanceof ApiError ? err.message : 'دریافت شاخص‌های واقعی سرور ناموفق بود.');
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isDemoMode) void loadServerMetrics();
  }, [isDemoMode, loadServerMetrics]);

  const simulatedLogs = [
    { time: '12:51:02', level: 'info', msg: '[POSTGRES] استخر اتصال دیتابیس پایدار: ۴۸ فعال، ۱۲ آماده.' },
    { time: '12:50:45', level: 'info', msg: '[DISPATCH] ورکر پیامک دسته‌ای ۲۴ پیامک نوبت را ارسال کرد.' },
    { time: '12:49:12', level: 'warn', msg: '[GATEWAY] تاخیر خط کاوه‌نگار افزایش یافت؛ سوییچ هوشمند به خط پشتیبان.' },
    { time: '12:48:00', level: 'info', msg: '[CRON] پشتیبان‌گیری خودکار دیتابیس با موفقیت ثبت شد (۱.۴ گیگابایت).' },
    { time: '12:45:22', level: 'error', msg: '[AUTH] تلاش ناموفق ورود به ادمین از IP 5.160.89.44 مسدود شد.' },
    { time: '12:42:19', level: 'info', msg: '[WEBSOCKET] اتصال زنده سالن‌ها: ۳۴۲ سالن متصل.' },
  ];

  const filteredLogs = simulatedLogs.filter((l) => {
    if (logFilter === 'error') return l.level === 'error' || l.level === 'warn';
    if (logFilter === 'cron') return l.msg.includes('CRON') || l.msg.includes('DISPATCH');
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-zinc-900 dark:text-text-main flex items-center gap-2">
            <Activity className="w-5 h-5 text-rose-700 dark:text-rose-400" />
            سلامت سیستم و پایش زیرساخت
          </h2>
          <p className="text-xs text-text-muted dark:text-text-muted mt-0.5">
            پایش بار سرور، مصرف حافظه، کش Redis و صف‌های پیامک
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={runSystemDiagnostic}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-xl transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>تست سلامت سیستم</span>
          </button>
        </div>
      </div>

      {isDemoMode ? (
        <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/20 border border-amber-500/20 rounded-xl px-3 py-2">
          اعداد و لاگ‌های این صفحه دادهٔ نمونه‌اند و فقط برای پیش‌نمایش حالت Demo هستند.
        </p>
      ) : (
        <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] rounded-xl px-3 py-2">
          در نسخهٔ عملیاتی، این صفحه فعلاً فقط سلامت سرویس و اتصال پایگاه‌داده را بررسی می‌کند؛ پایش CPU، RAM، Redis و لاگ زنده هنوز راه‌اندازی نشده است.
        </p>
      )}

      {isDemoMode ? (
        <>
      {/* Hardware & Infrastructure KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div className="p-4 rounded-2xl bg-white dark:bg-elevated border border-stone-200/90 dark:border-border-default">
          <div className="flex items-center justify-between text-text-muted mb-2">
            <span>پردازنده سرور (CPU)</span>
            <Cpu className="w-4 h-4 text-rose-700 dark:text-rose-400" />
          </div>
          <span className="text-2xl font-bold text-zinc-900 dark:text-text-main tabular-nums">
            {toPersianDigits(metrics.cpuLoadPercentage)}٪
          </span>
          <div className="w-full bg-stone-100 dark:bg-zinc-800 h-1.5 rounded-full overflow-hidden mt-2">
            <div
              style={{ width: `${metrics.cpuLoadPercentage}%` }}
              className="bg-rose-600 h-full rounded-full"
            />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-elevated border border-stone-200/90 dark:border-border-default">
          <div className="flex items-center justify-between text-text-muted mb-2">
            <span>حافظه RAM</span>
            <HardDrive className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <span className="text-2xl font-bold text-zinc-900 dark:text-text-main tabular-nums">
            {toPersianDigits(Math.round((metrics.memoryUsageMb / metrics.totalMemoryMb) * 100))}٪
          </span>
          <div className="w-full bg-stone-100 dark:bg-zinc-800 h-1.5 rounded-full overflow-hidden mt-2">
            <div
              style={{ width: `${Math.round((metrics.memoryUsageMb / metrics.totalMemoryMb) * 100)}%` }}
              className="bg-indigo-600 h-full rounded-full"
            />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-elevated border border-stone-200/90 dark:border-border-default">
          <div className="flex items-center justify-between text-text-muted mb-2">
            <span>تاخیر پاسخگویی (Latency)</span>
            <Zap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {toPersianDigits(metrics.avgResponseTimeMs)} میلی‌ثانیه
          </span>
          <p className="text-[11px] text-text-subtle mt-2">عالی و در محدوده سبز</p>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-elevated border border-stone-200/90 dark:border-border-default">
          <div className="flex items-center justify-between text-text-muted mb-2">
            <span>کش Redis</span>
            <Database className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <span className="text-2xl font-bold text-zinc-900 dark:text-text-main tabular-nums">
            {toPersianDigits(metrics.redisCacheHitRate)}٪ هیت‌ریت
          </span>
          <p className="text-[11px] text-text-subtle mt-2">{toPersianDigits(metrics.activeWebsockets)} سالن متصل زنده</p>
        </div>
      </div>

      {/* Terminal / Live Server Log Card */}
      <div className="p-5 rounded-2xl bg-white dark:bg-elevated border border-stone-200/90 dark:border-border-default">
        <div className="flex items-center justify-between pb-3 border-b border-stone-100 dark:border-border-default text-xs">
          <div className="flex items-center gap-2 font-bold text-zinc-900 dark:text-text-main">
            <Terminal className="w-4 h-4 text-rose-700 dark:text-rose-400" />
            <span>لاگ‌های لحظه‌ای سرور</span>
          </div>

          <div className="flex items-center gap-1.5">
            {['all', 'error', 'cron'].map((filter) => (
              <button
                key={filter}
                onClick={() => setLogFilter(filter as any)}
                className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  logFilter === filter
                    ? 'bg-surface border border-border-default text-text-main font-semibold'
                    : 'text-text-muted hover:text-zinc-800'
                }`}
              >
                {filter === 'all' ? 'همه رویدادها' : filter === 'error' ? 'هشدار و خطا' : 'کرون جابز'}
              </button>
            ))}
          </div>
        </div>

        <p className="text-xs text-text-muted mt-3" dir="rtl">
          گزارش‌های این فهرست نمونه‌اند و از سرور نیامده‌اند.
        </p>
           <div className="p-3 bg-stone-50 dark:bg-elevated rounded-xl border border-stone-100 dark:border-border-default/80 my-3 font-mono text-xs space-y-2 max-h-72 overflow-y-auto" dir="ltr">
          {filteredLogs.map((log, i) => (
            <div key={i} className="flex items-start gap-2 text-left">
              <span className="text-text-subtle shrink-0">[{log.time}]</span>
              <span
                className={`font-semibold shrink-0 ${
                  log.level === 'error'
                    ? 'text-rose-700 dark:text-rose-400'
                    : log.level === 'warn'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                [{log.level.toUpperCase()}]
              </span>
              <span className="text-zinc-700 dark:text-text-muted break-all">{log.msg}</span>
            </div>
          ))}
        </div>
      </div>

        </>
      ) : (
        <div className="space-y-4">
          {metricsLoading && !serverMetrics && (
            <p role="status" aria-live="polite" className="text-xs text-[var(--text-secondary)]">در حال دریافت شاخص‌های واقعی فرایند و سرور…</p>
          )}
          {metricsError && (
            <div role="alert" className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error)] flex items-center justify-between gap-3">
              <span>{metricsError}</span>
              <button type="button" onClick={() => void loadServerMetrics()} disabled={metricsLoading} className="font-semibold underline underline-offset-2 disabled:opacity-50">
                تلاش دوباره
              </button>
            </div>
          )}
          {serverMetrics && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-1">
                  <span className="text-[var(--text-secondary)]">مدت اجرای فرایند</span>
                  <p className="text-xl font-bold text-[var(--text-primary)]">{formatUptime(serverMetrics.process.uptimeSeconds)}</p>
                  <span className="text-[11px] text-[var(--text-muted)]">Node.js {serverMetrics.process.nodeVersion}</span>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-1">
                  <span className="text-[var(--text-secondary)]">حافظهٔ فرایند (RSS)</span>
                  <p className="text-xl font-bold text-[var(--text-primary)]">{formatMegabytes(serverMetrics.process.memoryBytes.rss)}</p>
                  <span className="text-[11px] text-[var(--text-muted)]">Heap: {formatMegabytes(serverMetrics.process.memoryBytes.heapUsed)} از {formatMegabytes(serverMetrics.process.memoryBytes.heapTotal)}</span>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-1">
                  <span className="text-[var(--text-secondary)]">حافظهٔ آزاد سیستم</span>
                  <p className="text-xl font-bold text-[var(--text-primary)]">{formatMegabytes(serverMetrics.system.memoryBytes.free)}</p>
                  <span className="text-[11px] text-[var(--text-muted)]">از {formatMegabytes(serverMetrics.system.memoryBytes.total)}</span>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-1">
                  <span className="text-[var(--text-secondary)]">اتصال پایگاه‌داده</span>
                  <p className={`text-xl font-bold ${serverMetrics.database.status === 'connected' ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]'}`}>
                    {serverMetrics.database.status === 'connected' ? 'متصل' : serverMetrics.database.status === 'unreachable' ? 'در دسترس نیست' : 'پیکربندی نشده'}
                  </p>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {serverMetrics.database.latencyMs === null ? 'بدون زمان پاسخ' : `زمان پاسخ: ${toPersianDigits(serverMetrics.database.latencyMs)} میلی‌ثانیه`}
                  </span>
                </div>
              </div>
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">بار سیستم (Load Average)</h3>
                  <button type="button" onClick={() => void loadServerMetrics()} disabled={metricsLoading} className="text-xs font-semibold text-[var(--brand-accent)] underline underline-offset-2 disabled:opacity-50">
                    {metricsLoading ? 'در حال به‌روزرسانی…' : 'به‌روزرسانی'}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-3 text-center">
                  {serverMetrics.system.loadAverage.slice(0, 3).map((value, index) => (
                    <div key={index} className="rounded-xl bg-[var(--bg-elevated)] px-2 py-3">
                      <span className="block text-[11px] text-[var(--text-secondary)]">{['۱ دقیقه', '۵ دقیقه', '۱۵ دقیقه'][index]}</span>
                      <strong className="mt-1 block text-base tabular-nums text-[var(--text-primary)]">{toPersianDigits(value.toFixed(2))}</strong>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  سیستم‌عامل: {serverMetrics.system.platform} · {serverMetrics.system.architecture} · آخرین بررسی: {new Date(serverMetrics.checkedAt).toLocaleTimeString('fa-IR')}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                Redis، صف ارسال همگانی و جریان لاگ زنده هنوز در این نسخه راه‌اندازی نشده‌اند و به‌عنوان شاخص واقعی نمایش داده نمی‌شوند.
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
