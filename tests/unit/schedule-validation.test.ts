import { describe, it, expect } from 'vitest';
import { isValidIsoDateOnly, validateWorkingHoursInput } from '../../server/utils/scheduleValidation.ts';

describe('Schedule input validation', () => {
  it('accepts a partial weekly schedule with strict time and boolean values', () => {
    expect(validateWorkingHoursInput([
      { dayOfWeek: 0, startTime: '09:30', endTime: '17:00', isClosed: false },
      { dayOfWeek: 6, startTime: '00:00', endTime: '00:00', isClosed: true },
    ])).toEqual({
      valid: true,
      hours: [
        { dayOfWeek: 0, startTime: '09:30', endTime: '17:00', isClosed: false },
        { dayOfWeek: 6, startTime: '00:00', endTime: '00:00', isClosed: true },
      ],
    });
  });

  it('rejects malformed entries, duplicate days and more than seven rows', () => {
    expect(validateWorkingHoursInput(null)).toMatchObject({ valid: false, code: 'INVALID_HOURS_FORMAT' });
    expect(validateWorkingHoursInput([
      { dayOfWeek: 0, startTime: '09:30', endTime: '17:00', isClosed: false },
      { dayOfWeek: 0, startTime: '10:00', endTime: '18:00', isClosed: false },
    ])).toMatchObject({ valid: false, code: 'DUPLICATE_HOURS_DAY' });
    expect(validateWorkingHoursInput([
      { dayOfWeek: 0, startTime: '09:30', endTime: '17:00', isClosed: 'false' },
    ])).toMatchObject({ valid: false, code: 'INVALID_HOURS_ENTRY' });
    expect(validateWorkingHoursInput(
      Array.from({ length: 8 }, (_, dayOfWeek) => ({
        dayOfWeek: dayOfWeek % 7, startTime: '09:30', endTime: '17:00', isClosed: false,
      }))
    )).toMatchObject({ valid: false, code: 'INVALID_HOURS_FORMAT' });
  });

  it('rejects an open day with an inverted or malformed time range', () => {
    expect(validateWorkingHoursInput([
      { dayOfWeek: 1, startTime: '17:00', endTime: '09:00', isClosed: false },
    ])).toMatchObject({ valid: false, code: 'INVALID_HOURS_RANGE' });
    expect(validateWorkingHoursInput([
      { dayOfWeek: 1, startTime: '9:00', endTime: '17:00', isClosed: false },
    ])).toMatchObject({ valid: false, code: 'INVALID_HOURS_ENTRY' });
  });

  it('accepts real ISO dates and rejects impossible calendar dates', () => {
    expect(isValidIsoDateOnly('2026-12-04')).toBe(true);
    expect(isValidIsoDateOnly('2026-02-31')).toBe(false);
    expect(isValidIsoDateOnly('04-12-2026')).toBe(false);
    expect(isValidIsoDateOnly(new Date('2026-12-04'))).toBe(false);
  });
});
