import React, { useEffect, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';
import { SalonServiceItem, SalonStaffItem } from '../../mock/salonDirectoryData';
import { isValidMobile, toLatinDigits } from '../../utils/formatters';
import { SLOTS } from '../../utils/booking';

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
  const [staffName, setStaffName] = useState('');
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

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setPhone('');
    setServiceId(services[0]?.id ?? '');
    setStaffName(
      staff.find((member) => member.id === initialStaffId)?.name ?? staff[0]?.name ?? ''
    );
    setTime(toLatinDigits(initialBookingTime || '16:00'));
    setBookingDate(initialBookingDate || todayInTehran);
    setPrice(services[0] ? String(services[0].price) : '');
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
  const selectionError = submitted && (!serviceId || !staffName)
    ? 'انتخاب خدمت و متخصص الزامی است.'
    : undefined;
  const validDate = /^\\d{4}-\\d{2}-\\d{2}$/.test(bookingDate)
    && !Number.isNaN(Date.parse(bookingDate))
    && new Date(bookingDate + 'T00:00:00Z').toISOString().slice(0, 10) === bookingDate
    && bookingDate >= todayInTehran;
  const dateError = submitted && !validDate
    ? 'تاریخ معتبر و امروز یا یکی از روزهای آینده را انتخاب کنید.'
    : undefined;
  const validTime = /^([01]\\d|2[0-3]):[0-5]\\d$/.test(toLatinDigits(time));
  const timeError = submitted && !validTime ? 'ساعت معتبر در قالب ۲۴ ساعته وارد کنید.' : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitted(true);
    setSubmitError('');
    if (!name.trim() || !isValidMobile(phone) || !serviceId || !staffName || !validDate || !validTime) return;

    const service = services.find((s) => s.id === serviceId);
    setSubmitting(true);
    try {
      const ok = await onSubmit({
        clientName: name.trim(),
        clientPhone: phone.trim(),
        serviceName: service?.name ?? '',
        serviceId: service?.id ?? '',
        staffName,
        staffId: staff.find((st) => st.name === staffName)?.id ?? '',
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
          onChange={(e) => {
            setServiceId(e.target.value);
            const s = services.find((x) => x.id === e.target.value);
            if (s) setPrice(String(s.price));
          }}
          options={services.map((s) => ({ value: s.id, label: s.name }))}
        />

        <div className="grid sm:grid-cols-2 gap-4">
          <Select
            label="پرسنل"
            value={staffName}
            onChange={(e) => setStaffName(e.target.value)}
            options={staff.map((s) => ({ value: s.name, label: s.name }))}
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
