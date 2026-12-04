export interface NormalizedWorkingHour {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isClosed: boolean;
}
export type WorkingHoursValidation =
  | { valid: true; hours: NormalizedWorkingHour[] }
  | { valid: false; code: string; message: string };

const HH_MM = /^(?:[01]\\d|2[0-3]):[0-5]\\d$/;

export function validateWorkingHoursInput(value: unknown): WorkingHoursValidation {
  if (!Array.isArray(value) || value.length > 7) {
    return { valid: false, code: 'INVALID_HOURS_FORMAT', message: 'ساعات کاری باید حداکثر شامل یک برنامه برای هر روز هفته باشد.' };
  }
  const seenDays = new Set<number>();
  const hours: NormalizedWorkingHour[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return { valid: false, code: 'INVALID_HOURS_ENTRY', message: 'ساختار روز و ساعات کاری معتبر نیست.' };
    }
    const item = entry as Record<string, unknown>;
    const day = item.dayOfWeek;
    const start = item.startTime;
    const end = item.endTime;
    const closed = item.isClosed;
    if (
      !Number.isInteger(day) || (day as number) < 0 || (day as number) > 6 ||
      typeof start !== 'string' || !HH_MM.test(start) ||
      typeof end !== 'string' || !HH_MM.test(end) ||
      typeof closed !== 'boolean'
    ) {
      return { valid: false, code: 'INVALID_HOURS_ENTRY', message: 'روز هفته (۰ تا ۶)، ساعت (HH:MM) و وضعیت تعطیلی باید معتبر باشند.' };
    }
    const dayNumber = day as number;
    if (seenDays.has(dayNumber)) {
      return { valid: false, code: 'DUPLICATE_HOURS_DAY', message: 'برای یک روز هفته بیش از یک برنامه کاری ارسال شده است.' };
    }
    seenDays.add(dayNumber);
    if (!closed && start >= end) {
      return { valid: false, code: 'INVALID_HOURS_RANGE', message: 'ساعت شروع باید قبل از ساعت پایان باشد.' };
    }
    hours.push({ dayOfWeek: dayNumber, startTime: start, endTime: end, isClosed: closed });
  }
  return { valid: true, hours };
}

export function isValidIsoDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
