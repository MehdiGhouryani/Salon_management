/**
 * Booking test dates are derived from the Tehran business calendar so the
 * suite remains valid after the day it was authored.
 */

function tehranTodayUtcDate(): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  const year = Number(part('year'));
  const month = Number(part('month'));
  const day = Number(part('day'));

  if (!year || !month || !day) {
    throw new Error('Unable to resolve the current Tehran calendar date for booking tests.');
  }

  return new Date(Date.UTC(year, month - 1, day));
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function shiftIsoDate(date: string, offsetDays: number): string {
  const [year, month, day] = date.split('-').map(Number);
  if (!year || !month || !day || !Number.isInteger(offsetDays)) {
    throw new Error('Invalid ISO date or day offset in booking test fixture.');
  }
  return toIsoDate(new Date(Date.UTC(year, month - 1, day + offsetDays)));
}

export function nextTehranSaturday(): string {
  const today = tehranTodayUtcDate();
  const daysUntilSaturday = (6 - today.getUTCDay() + 7) % 7 || 7;
  today.setUTCDate(today.getUTCDate() + daysUntilSaturday);
  return toIsoDate(today);
}
