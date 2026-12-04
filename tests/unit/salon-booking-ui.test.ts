import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CustomerBooking } from '../../src/types/admin';
import type { SalonServiceItem, SalonStaffItem } from '../../src/mock/salonDirectoryData';
import { getWalkInServicesForStaff } from '../../src/components/salon/WalkInSheet';
import { BookingDetailSheet } from '../../src/components/salon/BookingDetailSheet';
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
    expect(html).not.toContain('تکمیل خدمت و ثبت تسویه حضوری');
  });

  it('renders no-show appointments as a terminal state without action buttons', () => {
    const html = renderBookingDetail('no_show');

    expect(html).toContain('مراجعه نکرد');
    expect(html).not.toContain('تأیید نوبت');
    expect(html).not.toContain('لغو نوبت');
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
      })
    );

    expect(html).toContain('تأیید لازم');
    expect(html).toContain('تسویه');
    expect(html).toContain('عدم مراجعه');
    expect(html).toContain('نیازمند تأیید');
    expect(html).toContain('در انتظار تسویه');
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
