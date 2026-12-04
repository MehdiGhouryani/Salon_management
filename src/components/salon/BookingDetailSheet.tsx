import React, { useEffect, useState } from 'react';
import { Phone, MessageSquare } from 'lucide-react';
import { CustomerBooking } from '../../types/admin';
import { SalonStaffItem } from '../../mock/salonDirectoryData';
import { Sheet } from '../ui/Sheet';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { formatNumber, shortDate } from '../../utils/formatters';
import { SLOTS } from '../../utils/booking';
import type {
  BookingAvailability,
  BookingAvailabilityRequest,
  BookingAvailabilityResult,
  BookingAvailabilitySlot,
} from '../../types/booking';

export interface BookingChanges {
  date: string;
  time: string;
  staffId: string;
  staffName: string;
  notes: string;
}

function getTodayInTehranIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    calendar: 'gregory',
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function getBookingDateInputValue(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(String(value || '').trim());
  return match?.[1] || getTodayInTehranIso();
}

export function getAvailableBookingSlots(
  availability: BookingAvailability | null | undefined
): BookingAvailabilitySlot[] {
  return availability?.slots.filter((slot) => slot.available) ?? [];
}

interface BookingDetailSheetProps {
  booking: CustomerBooking | null;
  staff: SalonStaffItem[];
  onClose: () => void;
  onApprove: (b: CustomerBooking) => void | Promise<void>;
  onSettle: (b: CustomerBooking) => void | Promise<void>;
  onCancel: (b: CustomerBooking, reason: string) => void | Promise<void>;
  onMarkNoShow: (b: CustomerBooking) => void | Promise<void>;
  onSave: (b: CustomerBooking, changes: BookingChanges) => boolean | Promise<boolean>;
  onLoadAvailability?: (request: BookingAvailabilityRequest) => Promise<BookingAvailabilityResult>;
  onSms: (b: CustomerBooking) => void;
  smsEnabled?: boolean;
}

const STATUS: Record<CustomerBooking['status'], { label: string; variant: 'warning' | 'success' | 'neutral' }> = {
  pending: { label: 'در انتظار تأیید', variant: 'warning' },
  confirmed: { label: 'در انتظار تسویه', variant: 'warning' },
  completed: { label: 'تسویه شد', variant: 'success' },
  cancelled: { label: 'لغو شد', variant: 'neutral' },
  no_show: { label: 'مراجعه نکرد', variant: 'neutral' },
};

export function getBookingStaffOptions(
  booking: Pick<CustomerBooking, 'serviceId' | 'staffId' | 'staffName'>,
  staff: SalonStaffItem[]
): Array<{ value: string; label: string }> {
  const currentStaffId = booking.staffId || staff.find((member) => member.name === booking.staffName)?.id || '';
  const eligibleStaff = staff.filter((member) => (
    member.id === currentStaffId ||
    member.isActive !== false &&
      (!booking.serviceId || member.assignedServiceIds === undefined ||
        member.assignedServiceIds.includes(booking.serviceId))
  ));
  const nameCounts = new Map<string, number>();
  for (const member of staff) {
    nameCounts.set(member.name, (nameCounts.get(member.name) || 0) + 1);
  }

  const options = eligibleStaff.map((member) => ({
    value: member.id,
    label: (nameCounts.get(member.name) || 0) > 1
      ? `${member.name} · ${member.specialty || member.role}`
      : member.name,
  }));
  if (currentStaffId && !options.some((option) => option.value === currentStaffId)) {
    options.unshift({ value: currentStaffId, label: booking.staffName || 'متخصص فعلی' });
  }
  return options;
}

const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-4 py-2.5 border-b border-[var(--border-subtle)] last:border-b-0">
    <dt className="text-[13px] text-[var(--text-secondary)]">{label}</dt>
    <dd className="text-sm text-[var(--text-primary)] text-end">{children}</dd>
  </div>
);

export const BookingDetailSheet: React.FC<BookingDetailSheetProps> = ({
  booking,
  staff,
  onClose,
  onApprove,
  onSettle,
  onCancel,
  onMarkNoShow,
  onSave,
  onLoadAvailability,
  onSms,
  smsEnabled = true,
}) => {
  const [bookingDate, setBookingDate] = useState('');
  const [time, setTime] = useState('');
  const [staffId, setStaffId] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmNoShow, setConfirmNoShow] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusAction, setStatusAction] = useState<'approve' | 'settle' | 'cancel' | 'no_show' | null>(null);
  const statusActionRef = React.useRef<{
    bookingId: string;
    action: 'approve' | 'settle' | 'cancel' | 'no_show';
  } | null>(null);
  const [availability, setAvailability] = useState<BookingAvailability | null>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState('');
  const availabilityRequest = React.useRef(0);

  const currentStaffId = booking
    ? booking.staffId || staff.find((member) => member.name === booking.staffName)?.id || ''
    : '';

  useEffect(() => {
    if (!booking) return;
    setBookingDate(getBookingDateInputValue(booking.date));
    setTime(booking.time);
    setStaffId(currentStaffId);
    setNotes(booking.notes || '');
    setConfirmCancel(false);
    setConfirmNoShow(false);
    setCancelReason('');
    setAvailability(null);
    setAvailabilityError('');
  }, [booking?.id, booking?.date, booking?.time, booking?.staffId, booking?.notes, currentStaffId]);

  useEffect(() => {
    statusActionRef.current = null;
    setStatusAction(null);
  }, [booking?.id]);

  useEffect(() => {
    if (!booking || booking.status !== 'confirmed' || !onLoadAvailability) {
      setAvailability(null);
      setAvailabilityLoading(false);
      setAvailabilityError('');
      return;
    }
    if (!booking.serviceId || !bookingDate || !staffId) {
      setAvailability(null);
      setAvailabilityLoading(false);
      setAvailabilityError('اطلاعات خدمت یا متخصص برای بررسی ساعت‌های آزاد کامل نیست.');
      return;
    }

    const requestId = ++availabilityRequest.current;
    setAvailability(null);
    setAvailabilityLoading(true);
    setAvailabilityError('');

    void onLoadAvailability({
      serviceId: booking.serviceId,
      date: bookingDate,
      staffId,
      excludeAppointmentId: booking.id,
    }).then((result) => {
      if (requestId !== availabilityRequest.current) return;
      if (!result.ok || !result.availability) {
        setAvailabilityError(result.message || 'بررسی ساعت‌های آزاد ناموفق بود.');
        return;
      }

      setAvailability(result.availability);
    }).catch(() => {
      if (requestId === availabilityRequest.current) {
        setAvailabilityError('ارتباط با سامانه برای بررسی ساعت‌های آزاد برقرار نشد.');
      }
    }).finally(() => {
      if (requestId === availabilityRequest.current) setAvailabilityLoading(false);
    });

    return () => {
      availabilityRequest.current += 1;
    };
  }, [booking?.id, booking?.serviceId, booking?.status, bookingDate, staffId, onLoadAvailability]);

  if (!booking) return null;
  const st = STATUS[booking.status];
  const awaitingApproval = booking.status === 'pending';
  const editable = booking.status === 'confirmed';
  const originalBookingDate = getBookingDateInputValue(booking.date);
  const dirty =
    bookingDate !== originalBookingDate ||
    time !== booking.time ||
    staffId !== currentStaffId ||
    notes !== (booking.notes || '');
  const demoSlots = SLOTS.includes(booking.time) ? SLOTS : [booking.time, ...SLOTS];
  const availableSlots = getAvailableBookingSlots(availability);
  const timeOptions = onLoadAvailability
    ? availableSlots.map((slot) => slot.time)
    : demoSlots;
  const selectedAvailabilitySlot = availableSlots.find((slot) => slot.time === time);
  const scheduleChanged =
    bookingDate !== originalBookingDate || time !== booking.time || staffId !== currentStaffId;
  const scheduleValid = !scheduleChanged || !onLoadAvailability || Boolean(
    !availabilityLoading && selectedAvailabilitySlot
  );
  const staffOptions = getBookingStaffOptions(booking, staff);
  const selectedStaffName = staff.find((member) => member.id === staffId)?.name || booking.staffName;

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(booking, {
        date: bookingDate !== originalBookingDate ? bookingDate : booking.date,
        time,
        staffId,
        staffName: selectedStaffName,
        notes,
      });
    } finally {
      setSaving(false);
    }
  };

  const runStatusAction = async (
    action: 'approve' | 'settle' | 'cancel' | 'no_show',
    handler: (target: CustomerBooking) => void | Promise<void>
  ) => {
    if (!booking || statusActionRef.current) return;
    const target = booking;
    statusActionRef.current = { bookingId: target.id, action };
    setStatusAction(action);
    try {
      await handler(target);
    } finally {
      const activeAction = statusActionRef.current;
      if (activeAction?.bookingId === target.id && activeAction.action === action) {
        statusActionRef.current = null;
        setStatusAction(null);
      }
    }
  };

  return (
    <Sheet
      isOpen
      onClose={onClose}
      title={booking.clientName}
      description={
        <span className="inline-flex items-center gap-2 flex-wrap">
          <span dir="ltr" className="tabular-nums">
            {booking.clientPhone}
          </span>
          <Badge variant={st.variant} size="sm">
            {st.label}
          </Badge>
        </span>
      }
      footer={
        editable || awaitingApproval ? (
          <div className="space-y-3">
            {awaitingApproval ? (
              <Button
                size="lg"
                className="w-full"
                variant="success"
                onClick={() => void runStatusAction('approve', onApprove)}
                isLoading={statusAction === 'approve'}
                disabled={statusAction !== null}
              >
                تأیید نوبت
              </Button>
            ) : (
              <Button
                size="lg"
                className="w-full"
                variant="success"
                onClick={() => void runStatusAction('settle', onSettle)}
                isLoading={statusAction === 'settle'}
                disabled={statusAction !== null}
              >
                تکمیل خدمت و ثبت تسویه حضوری
              </Button>
            )}
            {confirmCancel ? (
              <div className="rounded-xl border border-[var(--border-default)] p-3 space-y-3">
                <p className="text-sm text-[var(--text-primary)]">
                  نوبت «{booking.clientName}» ساعت {booking.time} لغو شود؟
                </p>
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium text-[var(--text-primary)]">دلیل لغو نوبت</span>
                  <textarea
                    rows={3}
                    maxLength={500}
                    required
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    placeholder="دلیل واقعی لغو را بنویسید…"
                    className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                  />
                  <span className="block text-xs text-[var(--text-muted)]">حداقل ۳ و حداکثر ۵۰۰ نویسه</span>
                </label>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { setConfirmCancel(false); setCancelReason(''); }}
                    disabled={statusAction !== null}
                  >
                    بازگشت
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => void runStatusAction('cancel', (target) => onCancel(target, cancelReason.trim()))}
                    isLoading={statusAction === 'cancel'}
                    disabled={statusAction !== null || cancelReason.trim().length < 3}
                  >
                    ثبت لغو نوبت
                  </Button>
                </div>
              </div>
            ) : confirmNoShow ? (
              <div className="rounded-xl border border-[var(--border-default)] p-3 space-y-3">
                <p className="text-sm text-[var(--text-primary)]">
                  عدم مراجعهٔ مشتری «{booking.clientName}» برای این نوبت ثبت شود؟
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmNoShow(false)}
                    disabled={statusAction !== null}
                  >
                    بازگشت
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void runStatusAction('no_show', onMarkNoShow)}
                    isLoading={statusAction === 'no_show'}
                    disabled={statusAction !== null}
                  >
                    تأیید عدم مراجعه
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmCancel(true)}
                  disabled={statusAction !== null}
                >
                  لغو نوبت
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmNoShow(true)}
                  disabled={statusAction !== null}
                >
                  ثبت عدم مراجعه
                </Button>
              </div>
            )}
          </div>
        ) : undefined
      }
    >
      <div className="grid grid-cols-2 gap-2">
        <a
          href={`tel:${booking.clientPhone}`}
          className="inline-flex items-center justify-center gap-2 h-10 rounded-xl border border-[var(--border-strong)] text-sm text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors"
        >
          <Phone className="w-4 h-4" /> تماس
        </a>
        <button
          type="button"
          onClick={() => onSms(booking)}
          disabled={!smsEnabled}
          title={!smsEnabled ? 'ارسال پیامک مستقیم هنوز به سرویس پیامک متصل نیست.' : undefined}
          className="inline-flex items-center justify-center gap-2 h-10 rounded-xl border border-[var(--border-strong)] text-sm text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
        >
          <MessageSquare className="w-4 h-4" /> {smsEnabled ? 'پیامک' : 'پیامک غیرفعال'}
        </button>
      </div>

      <dl className="mt-4">
        <Fact label="زمان">
          {shortDate(booking.date)}، ساعت {booking.time}
        </Fact>
        <Fact label="خدمت">{booking.serviceName}</Fact>
        <Fact label="پرسنل">{booking.staffName}</Fact>
        <Fact label="مبلغ">
          {formatNumber(booking.price)} <span className="text-[11px] text-[var(--text-muted)]">تومان</span>
        </Fact>
        <Fact label="کد پیگیری">
          <span dir="ltr">{booking.trackingCode}</span>
        </Fact>
        {booking.status === 'cancelled' && booking.cancellationReason && (
          <Fact label="دلیل لغو">{booking.cancellationReason}</Fact>
        )}
        {!editable && booking.notes && <Fact label="یادداشت">{booking.notes}</Fact>}
      </dl>

      {editable && (
        <div className="mt-5 space-y-4">
          <Input
            label="تاریخ نوبت"
            type="date"
            dir="ltr"
            value={bookingDate}
            min={getTodayInTehranIso()}
            onChange={(e) => setBookingDate(e.target.value)}
          />
          <fieldset>
            <legend className="text-sm font-medium text-[var(--text-primary)] mb-2">
              ساعت‌های آزاد
            </legend>
            {availabilityLoading ? (
              <p className="text-xs text-[var(--text-muted)]" role="status">در حال بررسی ظرفیت این تاریخ…</p>
            ) : availabilityError ? (
              <p className="text-xs text-[var(--status-error)]" role="alert">{availabilityError}</p>
            ) : onLoadAvailability && !availability?.isOpen ? (
              <p className="text-xs text-[var(--text-muted)]">{availability?.reason || 'برای این تاریخ امکان پذیرش نوبت وجود ندارد.'}</p>
            ) : timeOptions.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {availability?.reason || 'برای این متخصص و تاریخ، ساعت آزادی پیدا نشد.'}
              </p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {timeOptions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setTime(s)}
                  aria-pressed={time === s}
                  className={`h-10 rounded-xl border text-sm transition-colors cursor-pointer ${
                    time === s
                      ? 'border-[var(--text-primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold'
                      : 'border-[var(--border-strong)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]'
                  }`}
                >
                  {s}
                </button>
              ))}
              </div>
            )}
            {selectedAvailabilitySlot && (
              <p className="mt-2 text-xs text-[var(--text-muted)]">
                مدت خدمت: {selectedAvailabilitySlot.durationMinutes ?? availability?.serviceDurationMinutes ?? '—'} دقیقه
                {selectedAvailabilitySlot.price !== undefined && (
                  <> · مبلغ این متخصص: {formatNumber(selectedAvailabilitySlot.price)} تومان</>
                )}
              </p>
            )}
          </fieldset>
          <Select
            label="پرسنل"
            value={staffId}
            onChange={(e) => setStaffId(e.target.value)}
            options={staffOptions}
          />
          <Input
            label="یادداشت"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="مثلاً ترجیح رنگ"
          />
          {scheduleChanged && availabilityLoading && (
            <p className="text-xs text-[var(--text-muted)]">برای ذخیره جابه‌جایی، ابتدا بررسی ظرفیت کامل شود.</p>
          )}
          {scheduleChanged && !availabilityLoading && onLoadAvailability && !selectedAvailabilitySlot && !availabilityError && (
            <p className="text-xs text-[var(--status-error)]">
              برای ذخیره زمان جدید، یکی از ساعت‌های آزاد را انتخاب کنید.
            </p>
          )}
          {dirty && (
            <Button
              variant="secondary"
              size="md"
              onClick={handleSave}
              isLoading={saving}
              disabled={saving || !scheduleValid}
            >
              ذخیره تغییرات
            </Button>
          )}
        </div>
      )}
    </Sheet>
  );
};
