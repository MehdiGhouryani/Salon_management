import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CustomerBooking } from '../../src/types/admin';
import type { SalonServiceItem, SalonStaffItem } from '../../src/mock/salonDirectoryData';
import {
  getWalkInBookingErrorFeedback,
  getWalkInServicesForStaff,
} from '../../src/components/salon/WalkInSheet';
import {
  BookingDetailSheet,
  getAvailableBookingSlots,
  getBookingDateInputValue,
  getBookingStaffOptions,
} from '../../src/components/salon/BookingDetailSheet';
import { TodayTab } from '../../src/components/salon/TodayTab';

function booking(status: CustomerBooking['status']): CustomerBooking {
  return {
    id: `booking-${status}`,
    trackingCode: 'NOB-1234',
    salonId: 'sal-101',
    salonName: 'سالن آزمایشی',
    clientName: 'مشتری آزمایشی',
    clientPhone: '09360000000',
    serviceName: 'شینیون',
    serviceCategory: 'hair',
    staffName: 'متخصص آزمایشی',
    date: 'امروز',
    time: '۱۱:۳۰',
    price: 450000,
    paymentMethod: 'in_person',
    createdAt: '2026-12-03T08:00:00.000Z',
    status,
  };
}

function renderBookingDetail(status: CustomerBooking['status']): string {
  return renderToStaticMarkup(
    React.createElement(BookingDetailSheet, {
      booking: booking(status),
      staff: [],
      onClose: vi.fn(),
      onApprove: vi.fn(),
      onSettle: vi.fn(),
      onCancel: vi.fn(),
      onMarkNoShow: vi.fn(),
      onSave: vi.fn().mockResolvedValue(true),
      onSms: vi.fn(),
      smsEnabled: false,
    })
  );
}

describe('salon booking status UI', () => {
  it('renders a distinct approval action for pending appointments', () => {
    const html = renderBookingDetail('pending');

    expect(html).toContain('در انتظار تأیید');
    expect(html).toContain('تأیید نوبت');
    expect(html).toContain('لغو نوبت');
    expect(html).toContain('ثبت عدم مراجعه');
    expect(html).not.toContain('تکمیل خدمت و ثبت تسویه حضوری');
  });

  it('renders no-show appointments as a terminal state without action buttons', () => {
    const html = renderBookingDetail('no_show');

    expect(html).toContain('مراجعه نکرد');
    expect(html).not.toContain('تأیید نوبت');
    expect(html).not.toContain('لغو نوبت');
    expect(html).not.toContain('ثبت عدم مراجعه');
    expect(html).not.toContain('تکمیل خدمت و ثبت تسویه حضوری');
  });

  it('keeps confirmation and in-person settlement separate in the appointments list', () => {
    const html = renderToStaticMarkup(
      React.createElement(TodayTab, {
        bookings: [booking('pending'), booking('confirmed'), booking('no_show')],
        loading: false,
        onRetry: vi.fn(),
        onOpenBooking: vi.fn(),
        onSettle: vi.fn(),
        onNewBooking: vi.fn(),
        onOpenReports: vi.fn(),
      })
    );

    expect(html).toContain('تأیید لازم');
    expect(html).toContain('تسویه');
    expect(html).toContain('عدم مراجعه');
    expect(html).toContain('نیازمند تأیید');
    expect(html).toContain('در انتظار تسویه');
    expect(html).toContain('گزارش‌ها');
  });
});

describe('walk-in service and specialist eligibility', () => {
  const services: SalonServiceItem[] = [
    { id: 'hair-1', name: 'خدمت مو', category: 'hair', categoryLabel: 'مو', duration: '۶۰ دقیقه', price: 500000, description: '' },
    { id: 'spa-1', name: 'خدمت اسپا', category: 'spa', categoryLabel: 'اسپا', duration: '۶۰ دقیقه', price: 400000, description: '' },
  ];

  it('only offers services assigned to the selected specialist', () => {
    const specialist: SalonStaffItem = {
      id: 'staff-1',
      name: 'متخصص اسپا',
      role: 'متخصص',
      avatar: '',
      rating: 5,
      specialty: 'اسپا',
      assignedServiceIds: ['spa-1'],
      assignedServices: [{ serviceId: 'spa-1', customPrice: null, customDurationMinutes: null, isPrimary: true }],
    };

    expect(getWalkInServicesForStaff(services, specialist).map((service) => service.id)).toEqual(['spa-1']);
  });

  it('shows no services when server assignment metadata explicitly contains no assignments', () => {
    const specialist: SalonStaffItem = {
      id: 'staff-2',
      name: 'متخصص بدون خدمت',
      role: 'متخصص',
      avatar: '',
      rating: 5,
      specialty: '',
      assignedServiceIds: [],
      assignedServices: [],
    };

    expect(getWalkInServicesForStaff(services, specialist)).toEqual([]);
  });

  it('preserves the demo catalogue for legacy staff without assignment metadata', () => {
    const legacySpecialist: SalonStaffItem = {
      id: 'staff-3',
      name: 'متخصص نمایشی',
      role: 'متخصص',
      avatar: '',
      rating: 5,
      specialty: '',
    };

    expect(getWalkInServicesForStaff(services, legacySpecialist)).toEqual(services);
  });
});

describe('walk-in booking error feedback', () => {
  it('explains a specialist overlap and suggests another time or specialist', () => {
    const serverMessage = 'این بازه زمانی قبلاً رزرو شده است یا با نوبت دیگری تداخل دارد.';
    const feedback = getWalkInBookingErrorFeedback('SLOT_ALREADY_TAKEN', serverMessage);

    expect(feedback.title).toContain('تداخل');
    expect(feedback.message).toContain(serverMessage);
    expect(feedback.message).toContain('ساعت دیگری');
  });

  it('preserves the working-hours range and explains how to correct it', () => {
    const serverMessage = 'زمان درخواستی خارج از ساعات کاری (09:00 الی 17:00) می‌باشد.';
    const feedback = getWalkInBookingErrorFeedback('OUTSIDE_WORKING_HOURS', serverMessage);

    expect(feedback.title).toContain('برنامه کاری');
    expect(feedback.message).toContain('09:00 الی 17:00');
    expect(feedback.message).toContain('تمام مدت خدمت');
  });

  it('preserves the registered leave reason and suggests another booking window', () => {
    const serverMessage = 'در این تاریخ امکان پذیرش نوبت وجود ندارد (مرخصی شخصی).';
    const feedback = getWalkInBookingErrorFeedback('SCHEDULE_EXCEPTION_BLOCKED', serverMessage);

    expect(feedback.title).toContain('مرخصی');
    expect(feedback.message).toContain('مرخصی شخصی');
    expect(feedback.message).toContain('تاریخ یا ساعت دیگری');
  });

  it('explains when a service is not assigned to the selected specialist', () => {
    const feedback = getWalkInBookingErrorFeedback(
      'STAFF_NOT_ELIGIBLE_FOR_SERVICE',
      'این خدمت برای متخصص انتخابی فعال نیست.'
    );

    expect(feedback.title).toContain('تخصیص');
    expect(feedback.message).toContain('بخش متخصصان');
  });

  it('gives a manager an action when the salon hours are not configured', () => {
    const feedback = getWalkInBookingErrorFeedback('WORKING_HOURS_NOT_CONFIGURED');

    expect(feedback.title).toContain('تنظیم');
    expect(feedback.message).toContain('ساعات کاری سالن');
  });

  it('does not expose unknown internal codes and preserves a server message', () => {
    const feedback = getWalkInBookingErrorFeedback('SOME_INTERNAL_CODE', 'یک خطای قابل نمایش رخ داد.');

    expect(feedback.title).toBe('ثبت نوبت ناموفق بود');
    expect(feedback.message).toBe('یک خطای قابل نمایش رخ داد.');
    expect(feedback.message).not.toContain('SOME_INTERNAL_CODE');
  });

  it('uses a safe fallback when neither a known code nor a server message exists', () => {
    const feedback = getWalkInBookingErrorFeedback();

    expect(feedback.title).toBe('ثبت نوبت ناموفق بود');
    expect(feedback.message).toContain('اطلاعات را بررسی');
  });
});


describe('booking reschedule specialist selection', () => {
  it('uses stable specialist IDs and only offers staff assigned to the booked service', () => {
    const options = getBookingStaffOptions(
      { serviceId: 'service-1', staffId: 'staff-1', staffName: 'متخصص مشترک' },
      [
        {
          id: 'staff-1',
          name: 'متخصص مشترک',
          role: 'متخصص',
          avatar: '',
          rating: 5,
          specialty: 'رنگ مو',
          assignedServiceIds: ['service-1'],
        },
        {
          id: 'staff-2',
          name: 'متخصص مشترک',
          role: 'متخصص',
          avatar: '',
          rating: 5,
          specialty: 'ناخن',
          assignedServiceIds: ['service-2'],
        },
        {
          id: 'staff-3',
          name: 'متخصص دیگر',
          role: 'متخصص',
          avatar: '',
          rating: 5,
          specialty: 'رنگ مو',
          assignedServiceIds: ['service-1'],
        },
      ]
    );

    expect(options.map((option) => option.value)).toEqual(['staff-1', 'staff-3']);
    expect(options[0].label).toContain('رنگ مو');
  });

  it('keeps the existing specialist visible when current assignment metadata is missing', () => {
    const options = getBookingStaffOptions(
      { serviceId: 'service-1', staffId: 'staff-legacy', staffName: 'متخصص قدیمی' },
      []
    );

    expect(options).toEqual([{ value: 'staff-legacy', label: 'متخصص قدیمی' }]);
  });
});


describe('live booking availability options', () => {
  it('only exposes slots that the server marks as available', () => {
    const slots = getAvailableBookingSlots({
      isOpen: true,
      date: '2026-12-12',
      dayOfWeek: 0,
      dayName: 'شنبه',
      serviceDurationMinutes: 60,
      serviceName: 'خدمت آزمایشی',
      servicePrice: 500000,
      slots: [
        { time: '09:00', endTime: '10:00', available: false, conflictReason: 'رزرو شده' },
        { time: '09:30', endTime: '10:30', available: true, durationMinutes: 60, price: 500000 },
      ],
    });

    expect(slots.map((slot) => slot.time)).toEqual(['09:30']);
  });

  it('returns no selectable times when availability has not loaded', () => {
    expect(getAvailableBookingSlots(null)).toEqual([]);
  });
});


describe('booking date input normalization', () => {
  it('accepts a canonical date and strips an ISO timestamp suffix', () => {
    expect(getBookingDateInputValue('2026-12-05')).toBe('2026-12-05');
    expect(getBookingDateInputValue('2026-12-05T00:00:00.000Z')).toBe('2026-12-05');
  });
});
