import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '../ui/Button';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { SettingsSection } from './SettingsSection';
import { toPersianDigits } from '../../utils/formatters';
import type { SalonStaffItem } from '../../mock/salonDirectoryData';
import type {
  SalonException,
  SalonWorkingHour,
  ScheduleExceptionInput,
  StaffWorkingHours,
} from '../../hooks/useSalonOps';

interface WorkingHourDraft {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isClosed: boolean;
}

interface StaffHourDraft extends WorkingHourDraft {
  inheritSalon: boolean;
}

interface ScheduleManagementSectionProps {
  staff: SalonStaffItem[];
  workingHours: SalonWorkingHour[];
  staffHours: StaffWorkingHours[];
  exceptions: SalonException[];
  onSaveStaffHours: (staffId: string, hours: WorkingHourDraft[]) => Promise<boolean>;
  onAddException: (payload: ScheduleExceptionInput) => Promise<boolean>;
  onDeleteException: (exceptionId: string) => Promise<boolean>;
}

const DAY_LABELS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const INPUT_CLASS =
  'w-full min-h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--text-muted)] disabled:opacity-50';

const EXCEPTION_TYPES: Array<{ value: ScheduleExceptionInput['exceptionType']; label: string }> = [
  { value: 'holiday', label: 'تعطیلی' },
  { value: 'sick_leave', label: 'مرخصی استعلاجی' },
  { value: 'personal', label: 'مرخصی شخصی / استراحت' },
  { value: 'emergency', label: 'تعطیلی اضطراری' },
];

function createSalonDraft(hours: SalonWorkingHour[]): WorkingHourDraft[] {
  const byDay = new Map(hours.filter((hour) => hour.staff_id === null).map((hour) => [hour.day_of_week, hour]));
  return DAY_LABELS.map((_, dayOfWeek) => {
    const current = byDay.get(dayOfWeek);
    return {
      dayOfWeek,
      startTime: current?.start_time?.slice(0, 5) || '09:00',
      endTime: current?.end_time?.slice(0, 5) || '20:00',
      isClosed: current ? current.is_closed : true,
    };
  });
}

function createStaffDraft(
  hours: SalonWorkingHour[],
  salonHours: WorkingHourDraft[]
): StaffHourDraft[] {
  const byDay = new Map(hours.map((hour) => [hour.day_of_week, hour]));
  const salonByDay = new Map(salonHours.map((day) => [day.dayOfWeek, day]));
  return DAY_LABELS.map((_, dayOfWeek) => {
    const current = byDay.get(dayOfWeek);
    const inherited = salonByDay.get(dayOfWeek);
    return {
      dayOfWeek,
      inheritSalon: !current,
      startTime: current?.start_time?.slice(0, 5) || inherited?.startTime || '09:00',
      endTime: current?.end_time?.slice(0, 5) || inherited?.endTime || '20:00',
      isClosed: current ? current.is_closed : inherited?.isClosed ?? true,
    };
  });
}

function iranTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatDate(value: string): string {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return value;
  const date = new Date(`${value}T12:00:00.000Z`);
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Tehran',
  }).format(date);
}

function exceptionTypeLabel(value: string): string {
  return EXCEPTION_TYPES.find((type) => type.value === value)?.label || 'استثنا';
}

export const ScheduleManagementSection: React.FC<ScheduleManagementSectionProps> = ({
  staff,
  workingHours,
  staffHours,
  exceptions,
  onSaveStaffHours,
  onAddException,
  onDeleteException,
}) => {
  const activeStaff = useMemo(() => staff.filter((member) => member.isActive !== false), [staff]);
  const salonDraft = useMemo(() => createSalonDraft(workingHours), [workingHours]);
  const [selectedStaffId, setSelectedStaffId] = useState(activeStaff[0]?.id || '');
  const [staffDraft, setStaffDraft] = useState<StaffHourDraft[]>(() => createStaffDraft([], salonDraft));
  const [staffSaving, setStaffSaving] = useState(false);
  const [staffError, setStaffError] = useState('');
  const [exceptionStaffId, setExceptionStaffId] = useState('');
  const [exceptionType, setExceptionType] = useState<ScheduleExceptionInput['exceptionType']>('personal');
  const [startDate, setStartDate] = useState(iranTodayIso);
  const [endDate, setEndDate] = useState(iranTodayIso);
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState('12:00');
  const [endTime, setEndTime] = useState('13:00');
  const [reason, setReason] = useState('');
  const [exceptionSaving, setExceptionSaving] = useState(false);
  const [exceptionError, setExceptionError] = useState('');
  const [deletingExceptionId, setDeletingExceptionId] = useState('');

  const selectedSchedule = staffHours.find((entry) => entry.staffId === selectedStaffId);
  useEffect(() => {
    if (!activeStaff.some((member) => member.id === selectedStaffId)) {
      setSelectedStaffId(activeStaff[0]?.id || '');
    }
  }, [activeStaff, selectedStaffId]);

  useEffect(() => {
    setStaffDraft(createStaffDraft(selectedSchedule?.hours || [], salonDraft));
    setStaffError('');
  }, [selectedStaffId, selectedSchedule?.hours, salonDraft]);

  const updateStaffDay = (dayOfWeek: number, patch: Partial<StaffHourDraft>) => {
    setStaffDraft((current) =>
      current.map((day) => day.dayOfWeek === dayOfWeek ? { ...day, ...patch } : day)
    );
  };

  const handleSaveStaffSchedule = async () => {
    if (!selectedStaffId || staffSaving) return;
    setStaffError('');

    const overrides = staffDraft.filter((day) => !day.inheritSalon);
    for (const day of overrides) {
      if (day.isClosed) continue;
      const salonDay = salonDraft.find((candidate) => candidate.dayOfWeek === day.dayOfWeek);
      if (!salonDay || salonDay.isClosed) {
        setStaffError(`سالن در روز ${DAY_LABELS[day.dayOfWeek]} تعطیل است؛ ابتدا ساعات سالن را تنظیم کنید.`);
        return;
      }
      if (day.startTime < salonDay.startTime || day.endTime > salonDay.endTime || day.startTime >= day.endTime) {
        setStaffError(`ساعات ${DAY_LABELS[day.dayOfWeek]} باید داخل بازه کاری سالن باشد.`);
        return;
      }
    }

    setStaffSaving(true);
    try {
      const payload = overrides.map((day) => ({
        dayOfWeek: day.dayOfWeek,
        startTime: day.startTime,
        endTime: day.endTime,
        isClosed: day.isClosed,
      }));
      const saved = await onSaveStaffHours(selectedStaffId, payload);
      if (!saved) setStaffError('ذخیره برنامه متخصص انجام نشد. ارتباط و دسترسی را بررسی کنید.');
    } finally {
      setStaffSaving(false);
    }
  };

  const handleResetStaffSchedule = async () => {
    if (!selectedStaffId || staffSaving) return;
    setStaffSaving(true);
    setStaffError('');
    try {
      const saved = await onSaveStaffHours(selectedStaffId, []);
      if (!saved) {
        setStaffError('بازگرداندن برنامه سالن انجام نشد. دوباره تلاش کنید.');
      } else {
        setStaffDraft(createStaffDraft([], salonDraft));
      }
    } finally {
      setStaffSaving(false);
    }
  };

  const handleAddException = async (event: React.FormEvent) => {
    event.preventDefault();
    if (exceptionSaving) return;
    setExceptionError('');

    if (!startDate || !endDate || startDate > endDate) {
      setExceptionError('تاریخ شروع و پایان را به‌درستی انتخاب کنید.');
      return;
    }
    if (!allDay && (!startTime || !endTime || startTime >= endTime)) {
      setExceptionError('ساعت شروع باید قبل از ساعت پایان باشد.');
      return;
    }
    if (!reason.trim()) {
      setExceptionError('دلیل تعطیلی، مرخصی یا استراحت را وارد کنید.');
      return;
    }

    setExceptionSaving(true);
    try {
      const saved = await onAddException({
        staffId: exceptionStaffId || null,
        startDate,
        endDate,
        ...(allDay ? {} : { startTime, endTime }),
        reason: reason.trim(),
        exceptionType,
        isAvailable: false,
      });
      if (saved) {
        setReason('');
        setAllDay(true);
        setStartDate(iranTodayIso());
        setEndDate(iranTodayIso());
      } else {
        setExceptionError('ثبت استثنای تقویم انجام نشد. اطلاعات را بررسی و دوباره تلاش کنید.');
      }
    } finally {
      setExceptionSaving(false);
    }
  };

  const handleDeleteException = async (exceptionId: string) => {
    if (deletingExceptionId) return;
    setDeletingExceptionId(exceptionId);
    try {
      await onDeleteException(exceptionId);
    } finally {
      setDeletingExceptionId('');
    }
  };

  const sortedExceptions = useMemo(
    () => [...exceptions].sort((a, b) => a.start_date.localeCompare(b.start_date)),
    [exceptions]
  );

  return (
    <>
      <SettingsSection
        title="برنامه کاری متخصصان"
        description="هر متخصص می‌تواند در بعضی روزها برنامه اختصاصی داشته باشد یا ساعات سالن را دنبال کند."
      >
        {activeStaff.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">برای تنظیم برنامه اختصاصی، ابتدا یک متخصص فعال ثبت کنید.</p>
        ) : (
          <div className="space-y-4">
            <Select
              label="متخصص"
              value={selectedStaffId}
              onChange={(event) => setSelectedStaffId(event.target.value)}
              options={activeStaff.map((member) => ({ value: member.id, label: member.name }))}
            />
            <p className="text-xs leading-6 text-[var(--text-muted)]">
              برنامه اختصاصی نمی‌تواند از ساعات باز سالن فراتر برود. برای روزهایی که «مثل سالن» هستند، نیازی به ثبت جداگانه نیست.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {staffDraft.map((day) => {
                const salonDay = salonDraft.find((item) => item.dayOfWeek === day.dayOfWeek);
                return (
                  <article key={day.dayOfWeek} className="rounded-xl border border-[var(--border-subtle)] p-3 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">{DAY_LABELS[day.dayOfWeek]}</span>
                      <Select
                        size="sm"
                        value={day.inheritSalon ? 'salon' : 'custom'}
                        disabled={staffSaving}
                        onChange={(event) => updateStaffDay(day.dayOfWeek, { inheritSalon: event.target.value === 'salon' })}
                        options={[
                          { value: 'salon', label: 'مثل سالن' },
                          { value: 'custom', label: 'برنامه اختصاصی' },
                        ]}
                        className="max-w-[9.5rem]"
                      />
                    </div>
                    {day.inheritSalon ? (
                      <p className="text-xs text-[var(--text-secondary)]">
                        {salonDay && !salonDay.isClosed
                          ? `ساعات سالن: ${toPersianDigits(salonDay.startTime)} تا ${toPersianDigits(salonDay.endTime)}`
                          : 'سالن در این روز تعطیل است.'}
                      </p>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-xs text-[var(--text-secondary)]">پذیرش متخصص</span>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-[var(--text-muted)]">{day.isClosed ? 'تعطیل' : 'باز'}</span>
                            <Switch
                              label={`پذیرش متخصص در ${DAY_LABELS[day.dayOfWeek]}`}
                              checked={!day.isClosed}
                              disabled={staffSaving}
                              onChange={(open) => updateStaffDay(day.dayOfWeek, { isClosed: !open })}
                            />
                          </div>
                        </div>
                        {day.isClosed ? (
                          <p className="text-xs text-[var(--text-muted)]">در این روز برای این متخصص نوبت رزرو نمی‌شود.</p>
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block text-xs text-[var(--text-secondary)]">
                              از
                              <input
                                type="time"
                                dir="ltr"
                                value={day.startTime}
                                disabled={staffSaving}
                                onChange={(event) => updateStaffDay(day.dayOfWeek, { startTime: event.target.value })}
                                className={INPUT_CLASS + ' mt-1 text-left'}
                              />
                            </label>
                            <label className="block text-xs text-[var(--text-secondary)]">
                              تا
                              <input
                                type="time"
                                dir="ltr"
                                value={day.endTime}
                                disabled={staffSaving}
                                onChange={(event) => updateStaffDay(day.dayOfWeek, { endTime: event.target.value })}
                                className={INPUT_CLASS + ' mt-1 text-left'}
                              />
                            </label>
                          </div>
                        )}
                      </>
                    )}
                  </article>
                );
              })}
            </div>
            {staffError && <p role="alert" className="text-xs text-[var(--status-error)]">{staffError}</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="md" onClick={handleSaveStaffSchedule} isLoading={staffSaving}>
                ذخیره برنامه متخصص
              </Button>
              <Button size="md" variant="outline" disabled={staffSaving} onClick={handleResetStaffSchedule}>
                بازگشت همه روزها به برنامه سالن
              </Button>
            </div>
          </div>
        )}
      </SettingsSection>

      <SettingsSection
        title="مرخصی، تعطیلی و استراحت"
        description="می‌توانید یک روز کامل یا یک بازه ساعتی را برای کل سالن یا یک متخصص مسدود کنید."
      >
        <div className="space-y-4">
          <form onSubmit={handleAddException} className="rounded-xl border border-[var(--border-subtle)] p-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="محدوده"
                value={exceptionStaffId}
                onChange={(event) => setExceptionStaffId(event.target.value)}
                options={[
                  { value: '', label: 'کل سالن و همه متخصصان' },
                  ...activeStaff.map((member) => ({ value: member.id, label: member.name })),
                ]}
              />
              <Select
                label="نوع"
                value={exceptionType}
                onChange={(event) => setExceptionType(event.target.value as ScheduleExceptionInput['exceptionType'])}
                options={EXCEPTION_TYPES}
              />
              <label className="block text-xs text-[var(--text-secondary)]">
                از تاریخ
                <input
                  type="date"
                  dir="ltr"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                  className={INPUT_CLASS + ' mt-1 text-left'}
                  required
                />
              </label>
              <label className="block text-xs text-[var(--text-secondary)]">
                تا تاریخ
                <input
                  type="date"
                  dir="ltr"
                  min={startDate}
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                  className={INPUT_CLASS + ' mt-1 text-left'}
                  required
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg bg-[var(--bg-elevated)] px-3 py-2">
              <span className="text-xs text-[var(--text-secondary)]">استثنای تمام‌روز</span>
              <Switch
                label="استثنای تمام‌روز"
                checked={allDay}
                onChange={setAllDay}
              />
            </div>
            {!allDay && (
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs text-[var(--text-secondary)]">
                  ساعت شروع
                  <input type="time" dir="ltr" value={startTime} onChange={(event) => setStartTime(event.target.value)} className={INPUT_CLASS + ' mt-1 text-left'} required />
                </label>
                <label className="block text-xs text-[var(--text-secondary)]">
                  ساعت پایان
                  <input type="time" dir="ltr" value={endTime} onChange={(event) => setEndTime(event.target.value)} className={INPUT_CLASS + ' mt-1 text-left'} required />
                </label>
              </div>
            )}
            <label className="block text-xs text-[var(--text-secondary)]">
              دلیل / توضیح
              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={255}
                placeholder="مثلاً مرخصی، استراحت یا تعطیلی رسمی"
                className={INPUT_CLASS + ' mt-1'}
                required
              />
            </label>
            {exceptionError && <p role="alert" className="text-xs text-[var(--status-error)]">{exceptionError}</p>}
            <Button type="submit" size="md" isLoading={exceptionSaving}>ثبت در تقویم</Button>
          </form>

          <div className="space-y-2">
            {sortedExceptions.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">هنوز تعطیلی یا مرخصی‌ای در تقویم ثبت نشده است.</p>
            ) : sortedExceptions.map((entry) => {
              const scopeName = entry.staff_id
                ? staff.find((member) => member.id === entry.staff_id)?.name || 'متخصص حذف‌شده'
                : 'کل سالن';
              const dateLabel = entry.start_date === entry.end_date
                ? formatDate(entry.start_date)
                : `${formatDate(entry.start_date)} تا ${formatDate(entry.end_date)}`;
              const timeLabel = entry.start_time && entry.end_time
                ? `${toPersianDigits(entry.start_time.slice(0, 5))} تا ${toPersianDigits(entry.end_time.slice(0, 5))}`
                : 'تمام روز';
              return (
                <div key={entry.id} className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-subtle)] p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-primary)]">{entry.reason}</p>
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">
                      {exceptionTypeLabel(entry.exception_type)} · {scopeName}
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">{dateLabel} · {timeLabel}</p>
                  </div>
                  <Button
                    size="xs"
                    variant="ghost"
                    className="shrink-0 text-[var(--status-error)]"
                    disabled={Boolean(deletingExceptionId)}
                    isLoading={deletingExceptionId === entry.id}
                    onClick={() => handleDeleteException(entry.id)}
                    aria-label={`حذف استثنا: ${entry.reason}`}
                  >
                    حذف
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      </SettingsSection>
    </>
  );
};
