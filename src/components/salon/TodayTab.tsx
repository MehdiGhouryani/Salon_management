import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, List, Plus, Search } from 'lucide-react';
import { CustomerBooking } from '../../types/admin';
import { formatNumber, shortDate, toPersianDigits } from '../../utils/formatters';
import { useDebounce } from '../../hooks/useDebounce';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { PageTitle } from './PageTitle';
import { isTodayLabel, timeToMinutes, todayLabelFa } from '../../utils/booking';
import type { SalonStaffItem } from '../../mock/salonDirectoryData';
import type { SalonAppointment, SalonException, SalonWorkingHour, StaffWorkingHours } from '../../hooks/useSalonOps';
import {
  addSalonCalendarDays,
  formatSalonCalendarDate,
  getIranTodayIso,
  getSalonCalendarWeek,
  WeeklyAppointmentsCalendar,
} from './WeeklyAppointmentsCalendar';

type Filter = 'all' | 'pending' | 'confirmed' | 'done' | 'cancelled' | 'no_show';

const fa = (n: number) => toPersianDigits(String(n));
const sum = (list: CustomerBooking[]) => list.reduce((s, b) => s + (b.price || 0), 0);

interface TodayStats {
  todayAppointmentsCount: number;
  completed: number;
  confirmed: number;
  pending: number;
  cancelled: number;
  collectedRevenue: number;
  pendingCollectionRevenue: number;
  upcomingCount: number;
}

interface TodayTabProps {
  bookings: CustomerBooking[];
  /** Server-derived statistics (production); undefined in demo (computed locally). */
  stats?: TodayStats;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  onOpenBooking: (b: CustomerBooking) => void;
  onSettle: (b: CustomerBooking) => void;
  onNewBooking: () => void;
  onOpenReports?: () => void;
  /** demo only: jump to the customer site to place an online booking */
  onSimulateOnline?: () => void;
  calendarAppointments?: SalonAppointment[];
  calendarLoading?: boolean;
  calendarError?: string;
  workingHours?: SalonWorkingHour[];
  staffHours?: StaffWorkingHours[];
  exceptions?: SalonException[];
  staff?: SalonStaffItem[];
  onLoadCalendarRange?: (from: string, to: string) => void | Promise<void>;
  onCreateBooking?: (date: string, time: string, staffId?: string) => void;
}

const Figure: React.FC<{
  label: string;
  value: string;
  unit?: string;
  lead?: boolean;
  className?: string;
}> = ({ label, value, unit, lead, className = '' }) => (
  <div className={`p-4 sm:p-5 ${className}`}>
    <div className="text-[13px] text-[var(--text-secondary)]">{label}</div>
    <div className="mt-1.5 flex items-baseline gap-1.5">
      <span
        className={`leading-none ${
          lead ? 'text-[32px] font-bold' : 'text-2xl font-semibold'
        } text-[var(--text-primary)]`}
      >
        {value}
      </span>
      {unit && <span className="text-[13px] text-[var(--text-muted)]">{unit}</span>}
    </div>
  </div>
);

const Row: React.FC<{
  b: CustomerBooking;
  showDay?: boolean;
  onOpen: (b: CustomerBooking) => void;
  onSettle: (b: CustomerBooking) => void;
}> = ({ b, showDay, onOpen, onSettle }) => {
  const muted = b.status === 'cancelled' || b.status === 'no_show';
  return (
    <li className="flex items-stretch border-b border-[var(--border-subtle)] last:border-b-0">
      <button
        type="button"
        onClick={() => onOpen(b)}
        className="flex-1 min-w-0 flex items-center gap-3 sm:gap-4 px-4 py-3.5 text-start hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
      >
        <span
          className={`w-12 sm:w-16 shrink-0 text-sm font-semibold tabular-nums ${
            muted ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
          }`}
        >
          {showDay && <span className="block text-xs font-normal text-[var(--text-muted)]">{shortDate(b.date)}</span>}
          {b.time}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={`block text-sm font-semibold truncate ${
              muted ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
            }`}
          >
            {b.clientName}
          </span>
          <span className="block text-[13px] text-[var(--text-secondary)] truncate mt-0.5">
            {b.serviceName} · {b.staffName}
          </span>
        </span>
        <span className="hidden sm:flex shrink-0 items-baseline gap-1.5">
          <span className="w-24 text-right text-sm tabular-nums text-[var(--text-primary)]">
            {formatNumber(b.price)}
          </span>
        </span>
      </button>
      <div className="shrink-0 w-[6.5rem] sm:w-28 flex flex-col sm:flex-row items-end sm:items-center justify-center sm:justify-end gap-1.5 pe-3 sm:pe-4">
        <span className="sm:hidden text-[13px] tabular-nums text-[var(--text-primary)]">
          {formatNumber(b.price)}
          <span className="text-[11px] text-[var(--text-muted)] ms-1">تومان</span>
        </span>
        {b.status === 'pending' && (
          <Badge variant="warning" size="sm">
            تأیید لازم
          </Badge>
        )}
        {b.status === 'confirmed' && (
          <Button variant="outline" size="sm" onClick={() => onSettle(b)}>
            تسویه
          </Button>
        )}
        {b.status === 'completed' && (
          <Badge variant="success" size="sm">
            تسویه شد
          </Badge>
        )}
        {b.status === 'cancelled' && (
          <Badge variant="neutral" size="sm">
            لغو شد
          </Badge>
        )}
        {b.status === 'no_show' && (
          <Badge variant="neutral" size="sm">
            عدم مراجعه
          </Badge>
        )}
      </div>
    </li>
  );
};

export const TodayTab: React.FC<TodayTabProps> = ({
  bookings,
  stats,
  loading = false,
  error = '',
  onRetry,
  onOpenBooking,
  onSettle,
  onNewBooking,
  onOpenReports,
  onSimulateOnline,
  calendarAppointments,
  calendarLoading = false,
  calendarError = '',
  workingHours = [],
  staffHours = [],
  exceptions = [],
  staff = [],
  onLoadCalendarRange,
  onCreateBooking,
}) => {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'list' | 'week'>('list');
  const [weekAnchor, setWeekAnchor] = useState<string>(getIranTodayIso);
  const q = useDebounce(search, 250).trim().toLowerCase();
  const todayIso = getIranTodayIso();
  const week = useMemo(() => getSalonCalendarWeek(weekAnchor), [weekAnchor]);
  const weekAppointments = calendarAppointments || (bookings as SalonAppointment[]);

  useEffect(() => {
    if (view === 'week' && onLoadCalendarRange) {
      void onLoadCalendarRange(week.startDate, week.endDate);
    }
  }, [view, week.startDate, week.endDate, onLoadCalendarRange]);

  const today = useMemo(
    () =>
      bookings
        .filter((b) => isTodayLabel(b.date))
        .sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time)),
    [bookings]
  );
  const later = useMemo(() => bookings.filter((b) => !isTodayLabel(b.date)), [bookings]);

  const pending = today.filter((b) => b.status === 'pending');
  const awaitingSettlement = today.filter((b) => b.status === 'confirmed');
  const done = today.filter((b) => b.status === 'completed');
  const pendingCount = bookings.filter((b) => b.status === 'pending').length;
  const awaitingSettlementCount = bookings.filter((b) => b.status === 'confirmed').length;
  const noShowCount = bookings.filter((b) => b.status === 'no_show').length;

  const matches = (b: CustomerBooking) => {
    const okFilter =
      filter === 'all' ||
      (filter === 'pending' && b.status === 'pending') ||
      (filter === 'confirmed' && b.status === 'confirmed') ||
      (filter === 'done' && b.status === 'completed') ||
      (filter === 'cancelled' && b.status === 'cancelled') ||
      (filter === 'no_show' && b.status === 'no_show');
    const okText =
      !q ||
      b.clientName.toLowerCase().includes(q) ||
      b.clientPhone.includes(q) ||
      b.serviceName.toLowerCase().includes(q) ||
      b.staffName.toLowerCase().includes(q);
    return okFilter && okText;
  };
  const todayShown = today.filter(matches);
  const laterShown = later.filter(matches);
  const filtering = filter !== 'all' || q !== '';

  let finding: string;
  if (today.length === 0) finding = 'امروز نوبتی ثبت نشده است.';
  else if (pending.length > 0)
    finding = `${fa(pending.length)} نوبت نیازمند تأیید است؛ اولین مورد ساعت ${pending[0].time} (${pending[0].clientName}).`;
  else if (awaitingSettlement.length > 0)
    finding = `${fa(awaitingSettlement.length)} نوبت منتظر تسویه است؛ اولین مورد ساعت ${awaitingSettlement[0].time} (${awaitingSettlement[0].clientName}).`;
  else finding = 'همه‌ی نوبت‌های امروز تعیین‌تکلیف شده‌اند.';

  const FILTERS: { id: Filter; label: string }[] = [
    { id: 'all', label: 'همه' },
    { id: 'pending', label: pendingCount ? `نیازمند تأیید ${fa(pendingCount)}` : 'نیازمند تأیید' },
    { id: 'confirmed', label: awaitingSettlementCount ? `در انتظار تسویه ${fa(awaitingSettlementCount)}` : 'در انتظار تسویه' },
    { id: 'done', label: 'تسویه‌شده' },
    { id: 'cancelled', label: 'لغو شده' },
    { id: 'no_show', label: noShowCount ? `عدم مراجعه ${fa(noShowCount)}` : 'عدم مراجعه' },
  ];

  return (
    <div>
      <PageTitle
        title={view === 'week' ? 'تقویم نوبت‌ها' : 'نوبت‌های امروز'}
        meta={view === 'week'
          ? formatSalonCalendarDate(week.startDate) + ' تا ' + formatSalonCalendarDate(week.endDate)
          : todayLabelFa()}
        sub={view === 'week' ? 'برنامه کاری متخصص‌ها، تعطیلی‌ها و نوبت‌های ثبت‌شده در بازه هفتگی.' : finding}
        action={
          <div className="flex items-center gap-2">
            {onOpenReports && (
              <Button variant="outline" size="md" onClick={onOpenReports}>
                گزارش‌ها
              </Button>
            )}
            <Button size="md" leftIcon={<Plus className="w-4 h-4" />} onClick={onNewBooking}>
              نوبت حضوری
            </Button>
          </div>
        }
      />

      {onLoadCalendarRange && (
      <div className="mt-4 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-[var(--bg-elevated)] p-1" role="group" aria-label="نمایش نوبت‌ها">
          <button
            type="button"
            onClick={() => setView('list')}
            aria-pressed={view === 'list'}
            className={view === 'list'
              ? 'inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm font-semibold text-[var(--text-primary)]'
              : 'inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-[var(--text-secondary)]'}
          >
            <List className="h-4 w-4" />
            فهرست
          </button>
          <button
            type="button"
            onClick={() => setView('week')}
            aria-pressed={view === 'week'}
            className={view === 'week'
              ? 'inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm font-semibold text-[var(--text-primary)]'
              : 'inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-[var(--text-secondary)]'}
          >
            <CalendarDays className="h-4 w-4" />
            تقویم هفته
          </button>
        </div>

        {view === 'week' && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setWeekAnchor(addSalonCalendarDays(week.startDate, -7))}
              aria-label="هفته قبل"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setWeekAnchor(todayIso)}
              className="h-9 rounded-lg border border-[var(--border-default)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
            >
              این هفته
            </button>
            <button
              type="button"
              onClick={() => setWeekAnchor(addSalonCalendarDays(week.startDate, 7))}
              aria-label="هفته بعد"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
      )}

      {view === 'list' && loading && (
        <div className="mb-4 flex items-center gap-2 text-sm text-[var(--text-secondary)]">
          <span className="w-4 h-4 border-2 border-[var(--brand-primary)] border-t-transparent rounded-full animate-spin" />
          در حال دریافت نوبت‌ها از سرور…
        </div>
      )}
      {view === 'list' && error && (
        <div className="mb-4 flex items-center justify-between gap-3 p-3 rounded-xl border border-[var(--status-error)] bg-rose-500/5">
          <p className="text-sm text-[var(--status-error)]">{error}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="text-xs font-semibold text-[var(--brand-primary)] hover:underline cursor-pointer"
            >
              تلاش دوباره
            </button>
          )}
        </div>
      )}
      {view === 'list' && (
      <div className="grid grid-cols-2 sm:grid-cols-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden">
        <Figure
          lead
          label="در انتظار تسویه"
          value={stats ? formatNumber(stats.pendingCollectionRevenue) : formatNumber(sum(awaitingSettlement))}
          unit="تومان"
          className="col-span-2 sm:col-span-1"
        />
        <Figure
          label={stats ? `تکمیل‌شده (${fa(stats.completed)})` : 'تسویه‌شده'}
          value={formatNumber(stats ? stats.collectedRevenue : sum(done))}
          unit="تومان"
          className="border-t sm:border-t-0 sm:border-s border-[var(--border-subtle)]"
        />
        <Figure
          label="نوبت‌های امروز"
          value={fa(stats ? stats.todayAppointmentsCount : today.length)}
          className="border-t sm:border-t-0 border-s border-[var(--border-subtle)]"
        />
      </div>
      )}

      {view === 'list' && bookings.length > 0 && (
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
          <div
            className="inline-flex max-w-full overflow-x-auto rounded-xl bg-[var(--bg-elevated)] p-1 gap-1"
            role="group"
            aria-label="فیلتر وضعیت"
          >
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                aria-pressed={filter === f.id}
                className={`h-8 px-3 rounded-lg text-sm whitespace-nowrap transition-colors cursor-pointer ${
                  filter === f.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border-default)]'
                    : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          {bookings.length > 6 && (
            <label className="relative block sm:w-64">
              <span className="sr-only">جستجوی نوبت</span>
              <Search className="absolute top-1/2 -translate-y-1/2 start-3 w-4 h-4 text-[var(--text-muted)] pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="نام، تلفن، خدمت یا پرسنل"
                className="w-full h-10 ps-9 pe-3 rounded-xl bg-[var(--bg-subsurface)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
              />
            </label>
          )}
        </div>
      )}

      {view === 'list' && (
      <div className="mt-4 space-y-6">
        {bookings.length === 0 && !loading && !error && (
          <EmptyState
            title="هنوز نوبتی ثبت نشده"
            description="نوبت‌های آنلاین مشتریان و نوبت‌های حضوری شما به ترتیب ساعت همین‌جا می‌آیند."
            action={{
              label: 'ثبت نوبت حضوری',
              onClick: onNewBooking,
              icon: <Plus className="w-4 h-4" />,
            }}
          >
            {onSimulateOnline && (
              <button
                type="button"
                onClick={onSimulateOnline}
                className="mt-3 text-sm text-[var(--brand-accent)] hover:underline cursor-pointer"
              >
                ثبت یک نوبت آزمایشی از وب‌سایت مشتریان
              </button>
            )}
          </EmptyState>
        )}

        {bookings.length > 0 && filtering && todayShown.length + laterShown.length === 0 && (
          <EmptyState
            title="نوبتی با این فیلتر پیدا نشد"
            action={{
              label: 'پاک کردن فیلتر',
              variant: 'outline',
              onClick: () => {
                setFilter('all');
                setSearch('');
              },
            }}
          />
        )}

        {bookings.length > 0 && today.length === 0 && !filtering && (
          <EmptyState
            title="امروز نوبتی ندارید"
            description="نوبت‌های روزهای بعد در پایین فهرست شده‌اند."
          />
        )}

        {todayShown.length > 0 && (
          <section>
            <h2 className="flex items-baseline gap-2 mb-2 text-base font-semibold text-[var(--text-primary)]">
              امروز
              <span className="text-sm font-normal text-[var(--text-muted)]">
                {fa(todayShown.length)} نوبت (مبالغ به تومان)
              </span>
            </h2>
            <ul className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden">
              {todayShown.map((b) => (
                <Row key={b.id} b={b} onOpen={onOpenBooking} onSettle={onSettle} />
              ))}
            </ul>
          </section>
        )}

        {laterShown.length > 0 && (
          <section>
            <h2 className="flex items-baseline gap-2 mb-2 text-base font-semibold text-[var(--text-primary)]">
              روزهای بعد
              <span className="text-sm font-normal text-[var(--text-muted)]">
                {fa(laterShown.length)} نوبت (مبالغ به تومان)
              </span>
            </h2>
            <ul className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] overflow-hidden">
              {laterShown.map((b) => (
                <Row key={b.id} b={b} showDay onOpen={onOpenBooking} onSettle={onSettle} />
              ))}
            </ul>
          </section>
        )}
      </div>
      )}

      {view === 'week' && (
        <WeeklyAppointmentsCalendar
          dates={week.dates}
          todayIso={todayIso}
          appointments={weekAppointments}
          workingHours={workingHours}
          staffHours={staffHours}
          exceptions={exceptions}
          staff={staff}
          loading={calendarLoading}
          error={calendarError}
          onRetry={onLoadCalendarRange
            ? () => { void onLoadCalendarRange(week.startDate, week.endDate); }
            : undefined}
          onOpenBooking={onOpenBooking}
          onCreateBooking={onCreateBooking}
        />
      )}
    </div>
  );
};
