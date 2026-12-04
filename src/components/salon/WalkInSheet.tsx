import React, { useEffect, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';
import { SalonServiceItem, SalonStaffItem } from '../../mock/salonDirectoryData';
import { isValidMobile, toLatinDigits } from '../../utils/formatters';
import { SLOTS, isValid24HourTime, isValidIsoDateOnOrAfter } from '../../utils/booking';

/**
 * Restrict manual-booking services to the selected specialist when assignment
 * metadata is available. Demo/legacy staff records without assignment metadata
 * retain the existing unfiltered catalogue.
 */
export function getWalkInServicesForStaff(
  services: SalonServiceItem[],
  member?: SalonStaffItem
): SalonServiceItem[] {
  if (!member) return services;

  const hasAssignmentMetadata =
    Array.isArray(member.assignedServiceIds) ||
    Array.isArray(member.assignedServices);
  if (!hasAssignmentMetadata) return services;

  const assignedServiceIds = new Set([
    ...(member.assignedServiceIds ?? []),
    ...(member.assignedServices ?? []).map((assignment) => assignment.serviceId),
  ]);
  return services.filter((service) => assignedServiceIds.has(service.id));
}


export interface WalkInBookingErrorFeedback {
  title: string;
  message: string;
}

/**
 * Turn the booking engine's stable error codes into clear next steps for a
 * salon manager. Preserve the server detail (such as working hours or a leave
 * reason) and add a concise action instead of exposing an internal code.
 */
export function getWalkInBookingErrorFeedback(
  code?: string,
  serverMessage?: string
): WalkInBookingErrorFeedback {
  const feedbackByCode: Record<string, { title: string; action: string }> = {
    SLOT_ALREADY_TAKEN: {
      title: 'این ساعت با نوبت دیگری تداخل دارد',
      action: 'ساعت دیگری انتخاب کنید یا متخصص دیگری را برگزینید.',
    },
    SLOT_UNAVAILABLE: {
      title: 'در این ساعت متخصص واجد شرایط خالی نیست',
      action: 'ساعت دیگری انتخاب کنید یا خدمت را به متخصص واجد شرایط دیگری بسپارید.',
    },
    OUTSIDE_WORKING_HOURS: {
      title: 'زمان انتخابی خارج از برنامه کاری است',
      action: 'زمان را طوری تغییر دهید که تمام مدت خدمت داخل ساعات کاری متخصص و سالن باشد.',
    },
    SCHEDULE_EXCEPTION_BLOCKED: {
      title: 'برای این بازه تعطیلی یا مرخصی ثبت شده است',
      action: 'تاریخ یا ساعت دیگری انتخاب کنید یا متخصص دیگری را برگزینید.',
    },
    STAFF_NOT_ELIGIBLE_FOR_SERVICE: {
      title: 'این خدمت به متخصص انتخابی تخصیص داده نشده است',
      action: 'خدمت دیگری انتخاب کنید یا تخصیص این خدمت را در بخش متخصصان بررسی کنید.',
    },
    WORKING_HOURS_NOT_CONFIGURED: {
      title: 'برنامه کاری این روز تنظیم نشده است',
      action: 'ابتدا ساعات کاری سالن را در تنظیمات تکمیل کنید.',
    },
    SALON_CLOSED: {
      title: 'سالن در این روز تعطیل است',
      action: 'روز دیگری انتخاب کنید یا برنامه کاری سالن را بررسی کنید.',
    },
    PAST_DATE_NOT_ALLOWED: {
      title: 'امکان ثبت نوبت در تاریخ گذشته وجود ندارد',
      action: 'تاریخ امروز یا یکی از روزهای آینده را انتخاب کنید.',
    },
    PAST_TIME_NOT_ALLOWED: {
      title: 'ساعت انتخابی برای امروز گذشته است',
      action: 'ساعتی بعد از زمان فعلی انتخاب کنید.',
    },
    DUPLICATE_BOOKING: {
      title: 'این نوبت قبلاً ثبت شده است',
      action: 'فهرست نوبت‌ها را بررسی کنید و از ثبت دوباره همان نوبت خودداری کنید.',
    },
    DATABASE_UNAVAILABLE: {
      title: 'ذخیره‌سازی موقتاً در دسترس نیست',
      action: 'نوبت ثبت نشده است؛ اتصال سامانه را بررسی و بعداً دوباره تلاش کنید.',
    },
    TIMEOUT: {
      title: 'پاسخ سرور دریافت نشد',
      action: 'پیش از تلاش دوباره، فهرست نوبت‌ها را بررسی کنید تا ثبت تکراری انجام نشود.',
    },
    NETWORK_ERROR: {
      title: 'ارتباط با سرور برقرار نشد',
      action: 'اتصال اینترنت را بررسی و وضعیت نوبت را در فهرست نوبت‌ها کنترل کنید.',
    },
  };

  const matched = code ? feedbackByCode[code] : undefined;
  const detail = serverMessage?.trim();
  if (!matched) {
    return {
      title: 'ثبت نوبت ناموفق بود',
      message: detail || 'امکان ثبت نوبت وجود ندارد. اطلاعات را بررسی و دوباره تلاش کنید.',
    };
  }

  return {
    title: matched.title,
    message: [detail, matched.action].filter(Boolean).join(' '),
  };
}

export interface WalkInValues {
  clientName: string;
  clientPhone: string;
  serviceName: string;
  serviceId: string;
  staffName: string;
  staffId: string;
  /** Persian digits normalized to Latin HH:MM for the engine. */
  time: string;
  /** Canonical Gregorian date (Asia/Tehran) selected in the sheet. */
  bookingDate: string;
  price: number;
}


interface WalkInSheetProps {
  isOpen: boolean;
  onClose: () => void;
  services: SalonServiceItem[];
  staff: SalonStaffItem[];
  initialBookingDate?: string;
  initialBookingTime?: string;
  initialStaffId?: string;
  /** returns true when the appointment was really created (the sheet then closes) */
  onSubmit: (v: WalkInValues) => boolean | Promise<boolean>;
}

/** Name and phone, one service, one time. Staff and price are filled in; both can be changed. */
export const WalkInSheet: React.FC<WalkInSheetProps> = ({
  isOpen,
  onClose,
  services,
  staff,
  initialBookingDate,
  initialBookingTime,
  initialStaffId,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [staffId, setStaffId] = useState('');
  const todayInTehran = new Intl.DateTimeFormat('en-CA', {
    calendar: 'gregory',
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [time, setTime] = useState('16:00');
  const [bookingDate, setBookingDate] = useState(todayInTehran);
  const [price, setPrice] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const selectedStaff = staff.find((member) => member.id === staffId);
  const availableServices = getWalkInServicesForStaff(services, selectedStaff);

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setPhone('');
    const nextStaff = staff.find((member) => member.id === initialStaffId) ?? staff[0];
    const nextServices = getWalkInServicesForStaff(services, nextStaff);
    const nextService = nextServices[0];
    setStaffId(nextStaff?.id ?? '');
    setServiceId(nextService?.id ?? '');
    setTime(toLatinDigits(initialBookingTime || '16:00'));
    setBookingDate(initialBookingDate || todayInTehran);
    setPrice(nextService ? String(nextService.price) : '');
    setSubmitted(false);
    setSubmitting(false);
    setSubmitError('');
  }, [isOpen, services, staff, initialBookingDate, initialBookingTime, initialStaffId, todayInTehran]);

  const nameError = submitted && !name.trim() ? 'نام مشتری را وارد کنید.' : undefined;
  const phoneError =
    submitted && !phone.trim()
      ? 'شماره موبایل را وارد کنید.'
      : submitted && !isValidMobile(phone)
        ? 'شماره باید با ۰۹ شروع شود و ۱۱ رقم باشد.'
        : undefined;
  const selectionError = submitted &&
    (!serviceId || !staffId || !availableServices.some((service) => service.id === serviceId))
    ? 'انتخاب یک خدمت مجاز و متخصص الزامی است.'
    : undefined;
  const validDate = isValidIsoDateOnOrAfter(bookingDate, todayInTehran);
  const dateError = submitted && !validDate
    ? 'تاریخ معتبر و امروز یا یکی از روزهای آینده را انتخاب کنید.'
    : undefined;
  const validTime = isValid24HourTime(time);
  const timeError = submitted && !validTime ? 'ساعت معتبر در قالب ۲۴ ساعته وارد کنید.' : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitted(true);
    setSubmitError('');
    if (
      !name.trim() ||
      !isValidMobile(phone) ||
      !serviceId ||
      !staffId ||
      !availableServices.some((service) => service.id === serviceId) ||
      !validDate ||
      !validTime
    ) return;

    const service = availableServices.find((item) => item.id === serviceId);
    setSubmitting(true);
    try {
      const ok = await onSubmit({
        clientName: name.trim(),
        clientPhone: phone.trim(),
        serviceName: service?.name ?? '',
        serviceId: service?.id ?? '',
        staffName: selectedStaff?.name ?? '',
        staffId,
        time: toLatinDigits(time),
        bookingDate,
        price: Math.max(0, parseInt(price, 10) || 0),
      });
      if (ok) onClose();
    } catch {
      setSubmitError('ثبت نوبت با خطا مواجه شد. اطلاعات را بررسی و دوباره تلاش کنید.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title="ثبت نوبت حضوری"
      description="برای مشتری‌ای که همین حالا در سالن است."
      footer={
        <Button type="submit" form="walk-in-form" size="lg" className="w-full" isLoading={submitting}>
          ثبت نوبت
        </Button>
      }
    >
      <form id="walk-in-form" onSubmit={handleSubmit} noValidate className="space-y-4">
        {submitError && <p role="alert" className="rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-sm text-[var(--status-error)]">{submitError}</p>}
        {selectionError && <p role="alert" className="text-xs text-[var(--status-error)]">{selectionError}</p>}
        <div className="grid sm:grid-cols-2 gap-4">
          <Input
            label="نام مشتری"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={nameError}
            autoComplete="off"
          />
          <Input
            label="شماره موبایل"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            error={phoneError}
            inputMode="tel"
            dir="ltr"
            placeholder="09121234567"
            tabularNums
          />
        </div>

        <Select
          label="خدمت"
          value={serviceId}
          disabled={availableServices.length === 0}
          onChange={(e) => {
            setServiceId(e.target.value);
            const selectedService = availableServices.find((service) => service.id === e.target.value);
            if (selectedService) setPrice(String(selectedService.price));
          }}
          options={availableServices.map((service) => ({ value: service.id, label: service.name }))}
        />
        {availableServices.length === 0 && (
          <p role="status" className="text-xs text-[var(--status-error)]">
            برای این متخصص هنوز خدمتی تخصیص داده نشده است. ابتدا تخصیص خدمات او را در بخش متخصصان بررسی کنید.
          </p>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          <Select
            label="پرسنل"
            value={staffId}
            onChange={(event) => {
              const nextStaffId = event.target.value;
              const nextStaff = staff.find((member) => member.id === nextStaffId);
              const nextServices = getWalkInServicesForStaff(services, nextStaff);
              const nextService = nextServices.find((service) => service.id === serviceId) ?? nextServices[0];
              setStaffId(nextStaffId);
              if (nextService?.id !== serviceId) {
                setServiceId(nextService?.id ?? '');
                setPrice(nextService ? String(nextService.price) : '');
              }
            }}
            options={staff.map((member) => ({ value: member.id, label: member.name }))}
          />
          <Input
            label="مبلغ (تومان)"
            type="number"
            inputMode="numeric"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            tabularNums
          />
        </div>

        <fieldset className="space-y-3">
          <Input
            label="تاریخ نوبت"
            type="date"
            value={bookingDate}
            min={todayInTehran}
            onChange={(e) => setBookingDate(e.target.value)}
            error={dateError}
            required
            dir="ltr"
            tabularNums
          />
          <Input
            label="ساعت شروع"
            type="time"
            value={toLatinDigits(time)}
            onChange={(e) => setTime(e.target.value)}
            error={timeError}
            required
            dir="ltr"
            tabularNums
            helperText="ساعت انتخابی هنگام ثبت، از نظر برنامه کاری و تداخل نوبت‌ها در سرور بررسی می‌شود."
          />
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {SLOTS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setTime(toLatinDigits(s))}
                aria-pressed={toLatinDigits(time) === toLatinDigits(s)}
                className={`h-10 rounded-xl border text-sm transition-colors cursor-pointer ${
                  toLatinDigits(time) === toLatinDigits(s)
                    ? 'border-[var(--text-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold'
                    : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </fieldset>
      </form>
    </Sheet>
  );
};
