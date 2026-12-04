import React, { useEffect, useState } from 'react';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { PageTitle } from './PageTitle';
import { SettingsSection } from './SettingsSection';
import { PLANS, PlanId } from './plans';
import type { SalonException, SalonWorkingHour, ScheduleExceptionInput, StaffWorkingHours } from '../../hooks/useSalonOps';
import type { SalonStaffItem } from '../../mock/salonDirectoryData';
import { ScheduleManagementSection } from './ScheduleManagementSection';

interface WorkingHourDraft {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isClosed: boolean;
}

const DAY_LABELS = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];

function createWorkingHourDraft(hours: SalonWorkingHour[]): WorkingHourDraft[] {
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

interface ProfileSalon {
  name: string;
  city?: string;
  ownerName?: string;
  phone?: string;
  plan?: string;
  planExpiry?: string;
}

interface ProfileTabProps {
  salon: ProfileSalon;
  isDemoMode: boolean;
  onlineBooking: boolean;
  onToggleOnlineBooking: (next: boolean) => void | Promise<void>;
  smsEnabled: boolean;
  onToggleSms: (next: boolean) => void | Promise<void>;
  settingsSaving?: boolean;
  isDark: boolean;
  onSetDark: (dark: boolean) => void;
  onOpenSubscription: () => void;
  salonOptions: { slug: string; name: string }[];
  currentSlug: string;
  onChangeSalon: (slug: string) => void;
  onOpenSuperAdmin: () => void;
  workingHours: SalonWorkingHour[];
  staffHours: StaffWorkingHours[];
  exceptions: SalonException[];
  staff: SalonStaffItem[];
  onSaveWorkingHours: (hours: WorkingHourDraft[]) => Promise<boolean>;
  onSaveStaffHours: (staffId: string, hours: WorkingHourDraft[]) => Promise<boolean>;
  onAddException: (payload: ScheduleExceptionInput) => Promise<boolean>;
  onDeleteException: (exceptionId: string) => Promise<boolean>;
}

const SettingRow: React.FC<{
  title: string;
  description?: string;
  children: React.ReactNode;
}> = ({ title, description, children }) => (
  <div className="flex items-center justify-between gap-4 py-3 border-b border-[var(--border-subtle)] last:border-b-0">
    <div className="min-w-0">
      <div className="text-sm font-medium text-[var(--text-primary)]">{title}</div>
      {description && <div className="text-[13px] text-[var(--text-secondary)] mt-0.5">{description}</div>}
    </div>
    {children}
  </div>
);

export const ProfileTab: React.FC<ProfileTabProps> = ({
  salon,
  isDemoMode,
  onlineBooking,
  onToggleOnlineBooking,
  smsEnabled,
  onToggleSms,
  settingsSaving = false,
  isDark,
  onSetDark,
  onOpenSubscription,
  salonOptions,
  currentSlug,
  onChangeSalon,
  onOpenSuperAdmin,
  workingHours,
  staffHours,
  exceptions,
  staff,
  onSaveWorkingHours,
  onSaveStaffHours,
  onAddException,
  onDeleteException,
}) => {
  const plan = salon.plan ? PLANS[salon.plan as PlanId] : undefined;
  const [hoursDraft, setHoursDraft] = useState<WorkingHourDraft[]>(() => createWorkingHourDraft(workingHours));
  const [hoursSaving, setHoursSaving] = useState(false);
  const [hoursError, setHoursError] = useState('');

  useEffect(() => {
    setHoursDraft(createWorkingHourDraft(workingHours));
  }, [workingHours]);

  const updateDay = (dayOfWeek: number, patch: Partial<WorkingHourDraft>) => {
    setHoursDraft((current) => current.map((day) => day.dayOfWeek === dayOfWeek ? { ...day, ...patch } : day));
  };

  const handleSaveWorkingHours = async () => {
    if (hoursSaving) return;
    setHoursSaving(true);
    setHoursError('');
    try {
      const saved = await onSaveWorkingHours(hoursDraft);
      if (!saved) setHoursError('ذخیره ساعات کاری انجام نشد. دوباره تلاش کنید.');
    } catch {
      setHoursError('ذخیره ساعات کاری انجام نشد. دوباره تلاش کنید.');
    } finally {
      setHoursSaving(false);
    }
  };
  return (
    <div>
      <PageTitle title="پروفایل" />

      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-5">
        <div className="flex items-center gap-4 py-5 border-b border-[var(--border-subtle)]">
          <Avatar name={salon.name} size={48} />
          <div className="min-w-0">
            <div className="text-base font-semibold text-[var(--text-primary)] truncate">
              {salon.name}
            </div>
            <div className="text-[13px] text-[var(--text-secondary)] mt-0.5">
              {[salon.ownerName && `مدیر: ${salon.ownerName}`, salon.city].filter(Boolean).join(' · ')}
            </div>
            {salon.phone && (
              <div dir="ltr" className="text-[13px] text-[var(--text-muted)] mt-0.5 tabular-nums text-end">
                <span dir="ltr">{salon.phone}</span>
              </div>
            )}
          </div>
        </div>

        <SettingsSection title="اشتراک">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-[var(--text-primary)]">
                  {plan ? plan.title : 'اشتراک فعال'}
                </span>
              </div>
              {plan && (
                <div className="text-[13px] text-[var(--text-secondary)] mt-1">{plan.features}</div>
              )}
              {salon.planExpiry && (
                <div className="text-[13px] text-[var(--text-muted)] mt-1">
                  انقضا: {salon.planExpiry}
                </div>
              )}
            </div>
            <Button variant="secondary" size="sm" onClick={onOpenSubscription}>
              تمدید یا ارتقا
            </Button>
          </div>
        </SettingsSection>

        {!isDemoMode && (
          <>
            <SettingsSection title="ساعات کاری سالن" description="برنامه هفتگی سالن برای محاسبه زمان‌های قابل رزرو استفاده می‌شود.">
            <div className="space-y-3">
              {hoursDraft.map((day) => (
                <div key={day.dayOfWeek} className="grid grid-cols-1 sm:grid-cols-[minmax(8rem,1fr)_1fr_1fr] items-center gap-3 rounded-xl border border-[var(--border-subtle)] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-[var(--text-primary)]">{DAY_LABELS[day.dayOfWeek]}</span>
                    <Switch
                      label={`باز بودن ${DAY_LABELS[day.dayOfWeek]}`}
                      checked={!day.isClosed}
                      disabled={hoursSaving}
                      onChange={(open) => updateDay(day.dayOfWeek, { isClosed: !open })}
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    از
                    <input
                      type="time"
                      value={day.startTime}
                      disabled={day.isClosed || hoursSaving}
                      onChange={(event) => updateDay(day.dayOfWeek, { startTime: event.target.value })}
                      className="min-w-0 flex-1 h-10 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 text-sm text-[var(--text-primary)] disabled:opacity-50"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    تا
                    <input
                      type="time"
                      value={day.endTime}
                      disabled={day.isClosed || hoursSaving}
                      onChange={(event) => updateDay(day.dayOfWeek, { endTime: event.target.value })}
                      className="min-w-0 flex-1 h-10 rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2 text-sm text-[var(--text-primary)] disabled:opacity-50"
                    />
                  </label>
                </div>
              ))}
              {hoursError && <p role="alert" className="text-xs text-[var(--status-error)]">{hoursError}</p>}
              <Button size="md" onClick={handleSaveWorkingHours} isLoading={hoursSaving}>
                ذخیره ساعات کاری
              </Button>
            </div>
            </SettingsSection>
            <ScheduleManagementSection
              staff={staff}
              workingHours={workingHours}
              staffHours={staffHours}
              exceptions={exceptions}
              onSaveStaffHours={onSaveStaffHours}
              onAddException={onAddException}
              onDeleteException={onDeleteException}
            />
          </>
        )}

        <SettingsSection title="نوبت‌دهی">
          <SettingRow
            title="پذیرش نوبت آنلاین"
            description="مشتری‌ها می‌توانند از وب‌سایت سالن نوبت بگیرند."
          >
            <Switch label="پذیرش نوبت آنلاین" checked={onlineBooking} disabled={settingsSaving} onChange={onToggleOnlineBooking} />
          </SettingRow>
          <SettingRow title="پیامک اطلاع‌رسانی نوبت" description="ترجیح ارسال پیامک‌های نوبت؛ ارسال خودکار یادآوری‌ها هنوز در این نسخه فعال نشده است.">
            <Switch label="پیامک اطلاع‌رسانی نوبت" checked={smsEnabled} disabled={settingsSaving} onChange={onToggleSms} />
          </SettingRow>
        </SettingsSection>

        <SettingsSection title="نمایش">
          <SettingRow title="حالت نمایش">
            <div className="inline-flex rounded-xl bg-[var(--bg-elevated)] p-1 gap-1" role="group" aria-label="حالت نمایش">
              {[
                { dark: false, label: 'روز' },
                { dark: true, label: 'شب' },
              ].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  aria-pressed={isDark === o.dark}
                  onClick={() => onSetDark(o.dark)}
                  className={`h-8 px-4 rounded-lg text-sm transition-colors cursor-pointer ${
                    isDark === o.dark
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold border border-[var(--border-default)]'
                      : 'text-[var(--text-secondary)] border border-transparent'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </SettingRow>
        </SettingsSection>

        {isDemoMode && (
          <SettingsSection title="ابزار نسخه دمو" description="فقط در پیش‌نمایش آزمایشی دیده می‌شود.">
            <div className="space-y-4">
              <Select
                label="سالن فعال"
                value={currentSlug}
                onChange={(e) => onChangeSalon(e.target.value)}
                options={salonOptions.map((s) => ({ value: s.slug, label: s.name }))}
              />
              <Button variant="outline" size="md" onClick={onOpenSuperAdmin}>
                رفتن به پنل ادمین
              </Button>
            </div>
          </SettingsSection>
        )}
      </div>
    </div>
  );
};
