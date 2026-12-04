import { toLatinDigits } from './formatters';

const SALON_TIME_ZONE = 'Asia/Tehran';

/** Shared front-end booking time utilities and customer/staff slot presets. */
export function timeToMinutes(value: string): number {
  const [hours, minutes] = toLatinDigits(value).split(':').map((part) => Number.parseInt(part, 10));
  return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(minutes) ? minutes : 0);
}

export function isValid24HourTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(toLatinDigits(value));
}

/** Validates a real Gregorian YYYY-MM-DD date, optionally not earlier than a minimum. */
export function isValidIsoDateOnOrAfter(value: string, minimumDate?: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  const isRealDate = parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
  return isRealDate && (!minimumDate || value >= minimumDate);
}

/** Normalizes PostgreSQL DATE JSON values (YYYY-MM-DD or ISO midnight timestamps). */
export function normalizeBookingDate(value: unknown): string {
  const raw = String(value ?? '').trim();
  const isoDate = /^(\\d{4}-\\d{2}-\\d{2})(?:$|T)/.exec(raw);
  return isoDate ? isoDate[1] : raw;
}

/** Labels may be Persian display text or canonical ISO dates from the API. */
export function isTodayLabel(value: string): boolean {
  if (value.startsWith('امروز')) return true;
  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: SALON_TIME_ZONE }).format(new Date());
    return value === today;
  } catch {
    return false;
  }
}

export function todayLabelFa(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: SALON_TIME_ZONE,
    }).format(date);
  } catch {
    return '';
  }
}

export const SLOTS = ['۱۰:۰۰', '۱۱:۳۰', '۱۲:۰۰', '۱۳:۰۰', '۱۴:۳۰', '۱۶:۰۰', '۱۷:۳۰', '۱۹:۰۰', '۲۰:۳۰'];
