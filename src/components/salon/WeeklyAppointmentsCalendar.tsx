import React, { useState } from 'react';
import { CalendarDays, Clock3, Plus } from 'lucide-react';
import type { CustomerBooking } from '../../types/admin';
import type { SalonStaffItem } from '../../mock/salonDirectoryData';
import { timeToMinutes, isTodayLabel, isValid24HourTime } from '../../utils/booking';
import { toPersianDigits } from '../../utils/formatters';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import type { SalonAppointment, SalonException, SalonWorkingHour, StaffWorkingHours } from '../../hooks/useSalonOps';

interface CalendarDateRange {
  startDate: string;
  endDate: string;
  dates: string[];
}

interface CalendarHours {
  state: 'unconfigured' | 'closed' | 'open';
  startTime?: string;
  endTime?: string;
}

export function getIranTodayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    calendar: 'gregory',
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
}

function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) return null;
  return parsed;
}

export function addSalonCalendarDays(isoDate: string, days: number): string {
  const parsed = parseIsoDate(isoDate);
  if (!parsed || !Number.isInteger(days)) {
    throw new RangeError('A valid ISO date and whole-day offset are required.');
  }
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export function getSalonCalendarWeek(anchorDate: string): CalendarDateRange {
  const parsed = parseIsoDate(anchorDate);
  if (!parsed) throw new RangeError('A valid ISO calendar date is required.');
  // The salon calendar is Saturday-first: Saturday=0 ... Friday=6.
  const saturdayOffset = (parsed.getUTCDay() + 1) % 7;
  const startDate = addSalonCalendarDays(anchorDate, -saturdayOffset);
  const dates = Array.from({ length: 7 }, (_, index) => addSalonCalendarDays(startDate, index));
  return { startDate, endDate: dates[6], dates };
}

export function getSalonCalendarWeekday(isoDate: string): number {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) throw new RangeError('A valid ISO calendar date is required.');
  return (parsed.getUTCDay() + 1) % 7;
}

function dateAtTehranNoon(isoDate: string): Date {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) throw new RangeError('A valid ISO calendar date is required.');
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 12));
}

export function formatSalonCalendarDay(isoDate: string): string {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(dateAtTehranNoon(isoDate));
}

export function formatSalonCalendarDate(isoDate: string): string {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: 'Asia/Tehran',
    day: 'numeric',
    month: 'long',
  }).format(dateAtTehranNoon(isoDate));
}

function salonHoursForDay(hours: SalonWorkingHour[], dayOfWeek: number): CalendarHours {
  const salonDay = hours.find((row) => row.staff_id === null && row.day_of_week === dayOfWeek);
  if (!salonDay) return { state: 'unconfigured' };
  if (salonDay.is_closed) return { state: 'closed' };
  if (timeToMinutes(salonDay.start_time) >= timeToMinutes(salonDay.end_time)) {
    return { state: 'closed' };
  }
  return { state: 'open', startTime: salonDay.start_time, endTime: salonDay.end_time };
}

/** Mirrors the booking rule: a specialist inherits or narrows salon hours, never extends them. */
export function getEffectiveStaffCalendarHours(
  staffId: string,
  dayOfWeek: number,
  salonHours: SalonWorkingHour[],
  staffHours: StaffWorkingHours[]
): CalendarHours {
  const salon = salonHoursForDay(salonHours, dayOfWeek);
  if (salon.state !== 'open') return salon;
  const override = staffHours
    .find((entry) => entry.staffId === staffId)
    ?.hours.find((row) => row.day_of_week === dayOfWeek);
  if (!override) return salon;
  if (override.is_closed) return { state: 'closed' };

  const startTime = timeToMinutes(override.start_time) > timeToMinutes(salon.startTime || '')
    ? override.start_time
    : salon.startTime;
  const endTime = timeToMinutes(override.end_time) < timeToMinutes(salon.endTime || '')
    ? override.end_time
    : salon.endTime;
  if (timeToMinutes(startTime || '') >= timeToMinutes(endTime || '')) {
    return { state: 'closed' };
  }
  return { state: 'open', startTime, endTime };
}

function shortTime(value?: string | null): string {
  if (!value) return '';
  return toPersianDigits(value.slice(0, 5));
}

function scheduleLabel(hours: CalendarHours): string {
  if (hours.state === 'unconfigured') return 'ثبت نشده';
  if (hours.state === 'closed') return 'تعطیل';
  return shortTime(hours.startTime) + ' تا ' + shortTime(hours.endTime);
}

const EXCEPTION_LABELS: Record<string, string> = {
  holiday: 'تعطیلی',
  sick_leave: 'مرخصی استعلاجی',
  personal: 'مرخصی',
  special_hours: 'وقفه کاری',
  emergency: 'تعطیلی اضطراری',
};

const STATUS_LABELS: Record<CustomerBooking['status'], string> = {
  pending: 'در انتظار تأیید',
  confirmed: 'تأیید شده',
  completed: 'تکمیل‌شده',
  cancelled: 'لغو شده',
  no_show: 'عدم مراجعه',
};

const STATUS_VARIANTS: Record<CustomerBooking['status'], 'warning' | 'success' | 'neutral'> = {
  pending: 'warning',
  confirmed: 'warning',
  completed: 'success',
  cancelled: 'neutral',
  no_show: 'neutral',
};

interface WeeklyAppointmentsCalendarProps {
  dates: string[];
  todayIso: string;
  appointments: SalonAppointment[];
  workingHours: SalonWorkingHour[];
  staffHours: StaffWorkingHours[];
  exceptions: SalonException[];
  staff: SalonStaffItem[];
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  onOpenBooking: (booking: CustomerBooking) => void;
  onCreateBooking?: (date: string, time: string, staffId?: string) => void;
}

export const WeeklyAppointmentsCalendar: React.FC<WeeklyAppointmentsCalendarProps> = ({
  dates,
  todayIso,
  appointments,
  workingHours,
  staffHours,
  exceptions,
  staff,
  loading = false,
  error = '',
  onRetry,
  onOpenBooking,
  onCreateBooking,
}) => {
  const activeStaff = staff.filter((member) => member.isActive !== false);
  const [staffFilter, setStaffFilter] = useState('all');
  const [draftTimes, setDraftTimes] = useState<Record<string, string>>({});
  const selectedStaff = activeStaff.find((member) => member.id === staffFilter);
  const visibleStaff = staffFilter === 'all' || !selectedStaff ? activeStaff : [selectedStaff];

  return (
    <div className="mt-4 space-y-3">
      <div className="flex items-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2.5 text-xs leading-6 text-[var(--text-secondary)]">
        <CalendarDays className="mt-1 h-4 w-4 shrink-0" />
        <p>برنامه کاری، مرخصی‌ها و نوبت‌های ثبت‌شده در این نما کنار هم قرار گرفته‌اند. آزاد بودن هر سانس همچنان با بررسی مدت خدمت و محدودیت‌های رزرو در سرور قطعی می‌شود.</p>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]" role="status">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--brand-primary)] border-t-transparent" />
          در حال دریافت نوبت‌های این هفته…
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--status-error)] bg-rose-500/5 p-3">
          <p className="text-sm text-[var(--status-error)]">{error}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="shrink-0 text-xs font-semibold text-[var(--brand-primary)] hover:underline">
              تلاش دوباره
            </button>
          )}
        </div>
      )}

      {activeStaff.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
          <span className="text-xs font-medium text-[var(--text-secondary)]">نمایش برنامه</span>
          <div className="w-56 max-w-[65%]">
            <Select
              size="sm"
              aria-label="فیلتر متخصص تقویم"
              value={selectedStaff ? staffFilter : 'all'}
              onChange={(event) => setStaffFilter(event.target.value)}
              options={[
                { value: 'all', label: 'همه متخصص‌ها' },
                ...activeStaff.map((member) => ({ value: member.id, label: member.name })),
              ]}
            />
          </div>
        </div>
      )}

      {dates.map((date) => {
        const weekday = getSalonCalendarWeekday(date);
        const salonHours = salonHoursForDay(workingHours, weekday);
        const dayExceptions = exceptions.filter((entry) =>
          entry.is_available !== true &&
          entry.start_date <= date &&
          entry.end_date >= date &&
          (!entry.staff_id || staffFilter === 'all' || entry.staff_id === staffFilter)
        );
        const salonAllDayException = dayExceptions.some((entry) =>
          !entry.staff_id && (!entry.start_time || !entry.end_time)
        );
        const dayAppointments = appointments
          .filter((appointment) =>
            appointment.date === date || (date === todayIso && isTodayLabel(appointment.date))
          )
          .filter((appointment) =>
            staffFilter === 'all' ||
            appointment.staffId === staffFilter ||
            (!appointment.staffId && appointment.staffName === selectedStaff?.name)
          )
          .sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));
        const activeBookings = dayAppointments.filter((appointment) =>
          appointment.status === 'pending' || appointment.status === 'confirmed' || appointment.status === 'completed'
        ).length;

        return (
          <section key={date} className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-[var(--text-primary)]">{formatSalonCalendarDay(date)}</h2>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]" dir="ltr">{date}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {date === todayIso && <Badge variant="success" size="sm">امروز</Badge>}
                <span className="text-xs tabular-nums text-[var(--text-secondary)]">
                  {toPersianDigits(String(activeBookings))} نوبت فعال
                </span>
              </div>
            </header>

            <div className="grid gap-4 p-3 sm:p-4 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)]">
              <div className="min-w-0 space-y-3">
                <div>
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
                    <Clock3 className="h-3.5 w-3.5" />
                    برنامه کاری
                  </div>
                  <div className="rounded-xl bg-[var(--bg-elevated)] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[var(--text-secondary)]">ساعات سالن</span>
                      <span className={salonAllDayException || salonHours.state === 'closed' ? 'font-semibold text-[var(--text-muted)]' : 'font-semibold text-[var(--text-primary)]'}>
                        {salonAllDayException ? 'تعطیل با استثنا' : scheduleLabel(salonHours)}
                      </span>
                    </div>
                    {activeStaff.length > 0 && (
                      <ul className="mt-2 space-y-2 border-t border-[var(--border-subtle)] pt-2">
                        {visibleStaff.map((member) => {
                          const hours = getEffectiveStaffCalendarHours(member.id, weekday, workingHours, staffHours);
                          const relevantExceptions = dayExceptions.filter((entry) =>
                            !entry.staff_id || entry.staff_id === member.id
                          );
                          const allDayException = relevantExceptions.find((entry) =>
                            !entry.start_time || !entry.end_time
                          );
                          const timedExceptions = relevantExceptions.filter((entry) =>
                            entry.start_time && entry.end_time
                          );
                          const label = salonAllDayException
                            ? 'تعطیل سالن'
                            : allDayException
                              ? (EXCEPTION_LABELS[allDayException.exception_type] || 'غیبت ثبت‌شده')
                              : scheduleLabel(hours);

                          return (
                            <li key={member.id} className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">{member.name}</span>
                                <span className="shrink-0 text-[var(--text-secondary)]">{label}</span>
                              </div>
                              {timedExceptions.map((entry) => (
                                <p key={entry.id} className="text-[11px] leading-5 text-[var(--status-warning)]">
                                  {EXCEPTION_LABELS[entry.exception_type] || 'محدودیت'} · {shortTime(entry.start_time)} تا {shortTime(entry.end_time)}
                                  {entry.reason ? ' · ' + entry.reason : ''}
                                </p>
                              ))}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {workingHours.length === 0 && (
                      <p className="mt-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] leading-5 text-[var(--text-muted)]">
                        ساعات کاری سالن هنوز در تنظیمات ثبت نشده است.
                      </p>
                    )}
                  </div>
                </div>

                {dayExceptions.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">تعطیلی‌ها و مرخصی‌ها</div>
                    <ul className="space-y-1.5">
                      {dayExceptions.map((entry) => {
                        const scope = entry.staff_id
                          ? staff.find((member) => member.id === entry.staff_id)?.name || 'یک متخصص'
                          : 'کل سالن';
                        const period = entry.start_time && entry.end_time
                          ? shortTime(entry.start_time) + ' تا ' + shortTime(entry.end_time)
                          : 'تمام‌روز';
                        return (
                          <li key={entry.id} className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-2 text-[11px] leading-5 text-[var(--text-secondary)]">
                            <span className="font-semibold text-[var(--text-primary)]">{scope}</span>
                            {' · '}{EXCEPTION_LABELS[entry.exception_type] || 'محدودیت'}
                            {' · '}{period}
                            {entry.reason ? ' · ' + entry.reason : ''}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <div className="mb-2 text-xs font-semibold text-[var(--text-secondary)]">نوبت‌ها</div>
                {dayAppointments.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[var(--border-default)] px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                    نوبتی برای این روز ثبت نشده است.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {dayAppointments.map((appointment) => (
                      <li key={appointment.id}>
                        <button
                          type="button"
                          onClick={() => onOpenBooking(appointment)}
                          className="flex w-full items-center gap-3 rounded-xl border border-[var(--border-subtle)] px-3 py-2.5 text-start transition-colors hover:bg-[var(--bg-elevated)]"
                          aria-label={'نمایش نوبت ' + appointment.clientName + ' ساعت ' + appointment.time}
                        >
                          <span className="w-[5.5rem] shrink-0 text-xs font-semibold tabular-nums text-[var(--text-primary)]" dir="ltr">
                            {shortTime(appointment.time)}
                            {appointment.endTime && <span className="block mt-1 text-[10px] font-normal text-[var(--text-muted)]">{shortTime(appointment.endTime)}</span>}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-semibold text-[var(--text-primary)]">{appointment.clientName}</span>
                            <span className="mt-1 block truncate text-[11px] text-[var(--text-secondary)]">{appointment.serviceName} · {appointment.staffName}</span>
                          </span>
                          <Badge variant={STATUS_VARIANTS[appointment.status]} size="sm">{STATUS_LABELS[appointment.status]}</Badge>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {onCreateBooking && (
                  <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                    {date < todayIso ? (
                      <p className="text-[11px] text-[var(--text-muted)]">برای روزهای گذشته امکان ثبت نوبت جدید وجود ندارد.</p>
                    ) : activeStaff.length === 0 ? (
                      <p className="text-[11px] text-[var(--text-muted)]">برای ثبت نوبت، ابتدا یک متخصص فعال تعریف کنید.</p>
                    ) : (
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-[7.5rem] flex-1">
                          <Input
                            size="sm"
                            label="ساعت شروع"
                            type="time"
                            required
                            dir="ltr"
                            value={draftTimes[date] || ''}
                            onChange={(event) => setDraftTimes((current) => ({
                              ...current,
                              [date]: event.target.value,
                            }))}
                          />
                        </div>
                        <Button
                          size="sm"
                          leftIcon={<Plus className="h-4 w-4" />}
                          disabled={!isValid24HourTime(draftTimes[date] || '')}
                          onClick={() => onCreateBooking(
                            date,
                            draftTimes[date],
                            selectedStaff ? selectedStaff.id : undefined
                          )}
                        >
                          ثبت نوبت
                        </Button>
                      </div>
                    )}
                    <p className="mt-2 text-[10px] leading-5 text-[var(--text-muted)]">
                      ساعت انتخابی، درخواست اولیه است و پیش از ثبت توسط سرور بررسی می‌شود.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
};
