import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CustomerBooking } from '../../src/types/admin';
import type { SalonException, SalonWorkingHour, StaffWorkingHours, SalonAppointment } from '../../src/hooks/useSalonOps';
import type { SalonStaffItem } from '../../src/mock/salonDirectoryData';
import { isValid24HourTime, isValidIsoDateOnOrAfter, normalizeBookingDate } from '../../src/utils/booking';
import {
  addSalonCalendarDays,
  formatSalonCalendarDay,
  getEffectiveStaffCalendarHours,
  getIranTodayIso,
  getSalonCalendarWeek,
  getSalonCalendarWeekday,
  WeeklyAppointmentsCalendar,
} from '../../src/components/salon/WeeklyAppointmentsCalendar';

const saturdayHours: SalonWorkingHour = {
  id: 'salon-saturday',
  staff_id: null,
  day_of_week: 0,
  start_time: '09:00',
  end_time: '17:00',
  is_closed: false,
};

const staff: SalonStaffItem = {
  id: 'staff-1',
  name: 'متخصص آزمایشی',
  role: 'متخصص',
  avatar: '',
  rating: 5,
  specialty: 'شینیون',
  isActive: true,
};

const appointment: SalonAppointment = {
  id: 'appointment-1',
  trackingCode: 'NOB-1234',
  salonId: 'salon-1',
  salonName: 'سالن آزمایشی',
  clientName: 'مشتری تقویم',
  clientPhone: '09360000000',
  serviceName: 'شینیون',
  serviceCategory: 'hair',
  staffName: 'متخصص آزمایشی',
  staffId: 'staff-1',
  date: '2026-12-05',
  time: '10:00',
  endTime: '11:30',
  price: 500000,
  paymentMethod: 'in_person',
  createdAt: '2026-12-01T10:00:00.000Z',
  status: 'confirmed',
};

describe('booking API date normalization', () => {
  it('normalizes PostgreSQL DATE values returned as ISO timestamps', () => {
    expect(normalizeBookingDate('2026-12-05')).toBe('2026-12-05');
    expect(normalizeBookingDate('2026-12-05T00:00:00.000Z')).toBe('2026-12-05');
    expect(normalizeBookingDate('2026-12-05T00:00:00+03:30')).toBe('2026-12-05');
    expect(normalizeBookingDate(null)).toBe('');
    expect(normalizeBookingDate('legacy-date')).toBe('legacy-date');
  });
});

describe('salon weekly calendar date rules', () => {
  it('starts the calendar week on Saturday and ends it on Friday', () => {
    const week = getSalonCalendarWeek('2026-12-04');

    expect(week.startDate).toBe('2026-11-28');
    expect(week.endDate).toBe('2026-12-04');
    expect(week.dates).toHaveLength(7);
    expect(week.dates[0]).toBe('2026-11-28');
    expect(week.dates[6]).toBe('2026-12-04');
    expect(getSalonCalendarWeekday('2026-11-28')).toBe(0);
    expect(getSalonCalendarWeekday('2026-12-04')).toBe(6);
  });

  it('adds calendar days across month and leap-year boundaries', () => {
    expect(addSalonCalendarDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addSalonCalendarDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(addSalonCalendarDays('2026-12-01', -1)).toBe('2026-11-30');
  });

  it('uses the Tehran calendar date, including its midnight boundary', () => {
    expect(getIranTodayIso(new Date('2026-12-04T20:30:00.000Z'))).toBe('2026-12-05');
    expect(getIranTodayIso(new Date('2026-12-04T20:29:59.000Z'))).toBe('2026-12-04');
    expect(formatSalonCalendarDay('2026-12-05')).toContain('شنبه');
  });

  it('rejects invalid date strings instead of silently shifting the calendar', () => {
    expect(() => getSalonCalendarWeek('2026-02-30')).toThrow(RangeError);
    expect(() => addSalonCalendarDays('not-a-date', 1)).toThrow(RangeError);
  });
});

describe('salon calendar effective specialist schedule', () => {
  it('inherits salon hours when the specialist has no override for the day', () => {
    expect(getEffectiveStaffCalendarHours('staff-1', 0, [saturdayHours], [])).toEqual({
      state: 'open',
      startTime: '09:00',
      endTime: '17:00',
    });
  });

  it('intersects specialist hours with salon hours and never extends them', () => {
    const staffSchedule: StaffWorkingHours[] = [{
      staffId: 'staff-1',
      staffName: staff.name,
      hours: [{
        id: 'staff-saturday',
        staff_id: 'staff-1',
        day_of_week: 0,
        start_time: '10:00',
        end_time: '18:00',
        is_closed: false,
      }],
    }];

    expect(getEffectiveStaffCalendarHours('staff-1', 0, [saturdayHours], staffSchedule)).toEqual({
      state: 'open',
      startTime: '10:00',
      endTime: '17:00',
    });
  });

  it('shows closed and unconfigured schedule states honestly', () => {
    const staffClosed: StaffWorkingHours[] = [{
      staffId: 'staff-1',
      staffName: staff.name,
      hours: [{
        id: 'staff-saturday-closed',
        staff_id: 'staff-1',
        day_of_week: 0,
        start_time: '00:00',
        end_time: '00:00',
        is_closed: true,
      }],
    }];

    expect(getEffectiveStaffCalendarHours('staff-1', 0, [saturdayHours], staffClosed)).toEqual({
      state: 'closed',
    });
    expect(getEffectiveStaffCalendarHours('staff-1', 1, [saturdayHours], [])).toEqual({
      state: 'unconfigured',
    });
    expect(getEffectiveStaffCalendarHours('staff-1', 0, [{ ...saturdayHours, is_closed: true }], [])).toEqual({
      state: 'closed',
    });
  });
});

describe('weekly appointments calendar rendering', () => {
  it('shows appointments, specialist schedule and dated exceptions in the selected day', () => {
    const exception: SalonException = {
      id: 'exception-1',
      staff_id: 'staff-1',
      start_date: '2026-12-05',
      end_date: '2026-12-05',
      start_time: null,
      end_time: null,
      reason: 'مرخصی شخصی',
      exception_type: 'personal',
      is_available: false,
    };

    const html = renderToStaticMarkup(React.createElement(WeeklyAppointmentsCalendar, {
      dates: ['2026-12-05'],
      todayIso: '2026-12-05',
      appointments: [appointment],
      workingHours: [saturdayHours],
      staffHours: [],
      exceptions: [exception],
      staff: [staff],
      onOpenBooking: () => undefined,
    }));

    expect(html).toContain('مشتری تقویم');
    expect(html).toContain('شینیون');
    expect(html).toContain('متخصص آزمایشی');
    expect(html).toContain('مرخصی');
    expect(html).toContain('مرخصی شخصی');
    expect(html).toContain('تأیید شده');
    expect(html).toContain('سانس همچنان با بررسی مدت خدمت');
  });

  it('validates 24-hour times consistently for Persian and Latin digits', () => {
    expect(isValid24HourTime('09:30')).toBe(true);
    expect(isValid24HourTime('۰۹:۳۰')).toBe(true);
    expect(isValid24HourTime('23:59')).toBe(true);
    expect(isValid24HourTime('24:00')).toBe(false);
    expect(isValid24HourTime('12:60')).toBe(false);
    expect(isValid24HourTime('9:30')).toBe(false);
  });

  it('accepts real Gregorian dates on or after today and rejects impossible or past dates', () => {
    expect(isValidIsoDateOnOrAfter('2024-02-29')).toBe(true);
    expect(isValidIsoDateOnOrAfter('2026-02-29')).toBe(false);
    expect(isValidIsoDateOnOrAfter('2026-12-05', '2026-12-04')).toBe(true);
    expect(isValidIsoDateOnOrAfter('2026-12-03', '2026-12-04')).toBe(false);
    expect(isValidIsoDateOnOrAfter('04-12-2026')).toBe(false);
  });

  it('renders staff filter and a day/time quick-booking action', () => {
    const html = renderToStaticMarkup(React.createElement(WeeklyAppointmentsCalendar, {
      dates: ['2026-12-05'],
      todayIso: '2026-12-04',
      appointments: [appointment],
      workingHours: [saturdayHours],
      staffHours: [],
      exceptions: [],
      staff: [staff],
      onOpenBooking: () => undefined,
      onCreateBooking: () => undefined,
    }));

    expect(html).toContain('فیلتر متخصص تقویم');
    expect(html).toContain('ساعت شروع');
    expect(html).toContain('ثبت نوبت');
    expect(html).toContain('type="time"');
  });

});
