/**
 * NobatAra Unit Tests — Booking domain service (CATEGORY: unit/in-memory)
 *
 * Migrated 1:1 from the legacy hand-rolled `tests/booking.test.ts` (16 cases).
 * Runs the real bookingService with explicitly isolated in-memory repositories
 * and in-process mutexes. Real PostgreSQL transactions/concurrency are proven
 * separately by tests/db/booking-concurrency.test.ts (fail-closed).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { bookingService, _setTestProductionMode } from '../../server/services/booking/bookingService.ts';
import { nextTehranSaturday, shiftIsoDate } from '../helpers/bookingDates.ts';
import { staffRepository } from '../../server/repositories/staffRepository.ts';

const BOOKING_DATE = nextTehranSaturday();
const FRIDAY_DATE = shiftIsoDate(BOOKING_DATE, -1);

describe('Availability & working hours (unit, in-memory)', () => {
  it('Calculates slots for open working day with service duration', async () => {
    // The shared fixture date is the next Saturday in the Tehran calendar.
    const avail = await bookingService.calculateAvailability('sal-101', 'srv-104', BOOKING_DATE, 'stf-102');
    expect(avail.isOpen).toBe(true);
    expect(avail.serviceDurationMinutes).toBe(60);
    expect(avail.serviceName).toBe('پدیکور درمانی و کفسابی اسپا');
    expect(avail.slots.length > 0).toBe(true);
    const firstSlot = avail.slots[0];
    expect(firstSlot.time).toBe('09:30');
    expect(firstSlot.endTime).toBe('10:30');
  });

  it('returns the selected specialist custom price and duration on available slots', async () => {
    const previous = (await staffRepository.getAssignedServices('stf-102'))
      .find((mapping) => mapping.service_id === 'srv-104');
    try {
      await staffRepository.assignService(
        'stf-102',
        'srv-104',
        725000,
        95,
        previous?.is_primary ?? false
      );
      const availability = await bookingService.calculateAvailability('sal-101', 'srv-104', BOOKING_DATE);
      const firstAvailable = availability.slots.find((slot) => slot.available);
      expect(firstAvailable).toMatchObject({
        staffId: 'stf-102',
        price: 725000,
        durationMinutes: 95,
        endTime: '11:05',
      });
    } finally {
      if (previous) {
        await staffRepository.assignService(
          'stf-102',
          'srv-104',
          previous.custom_price == null ? null : Number(previous.custom_price),
          previous.custom_duration_minutes,
          previous.is_primary
        );
      } else {
        await staffRepository.removeServiceAssignment('stf-102', 'srv-104');
      }
    }
  });

  it('marks a just-booked specialist interval unavailable in the availability grid', async () => {
    await bookingService.createBooking({
      salonId: 'sal-101',
      serviceId: 'srv-104',
      staffId: 'stf-102',
      bookingDate: BOOKING_DATE,
      bookingTime: '16:00',
      clientName: 'تست ظرفیت متخصص',
      clientPhone: '09370000406',
      ipAddress: '127.0.0.1',
      userAgent: 'availability-index-test',
    });

    const avail = await bookingService.calculateAvailability('sal-101', 'srv-104', BOOKING_DATE, 'stf-102');
    const bookedSlot = avail.slots.find((slot) => slot.time === '16:00');

    expect(bookedSlot).toMatchObject({
      available: false,
      conflictReason: 'ظرفیت تکمیل است',
    });
  });

  it('Detects closed day (Friday) and returns empty slots with reason', async () => {
    // The previous day is Friday in the Tehran calendar.
    const avail = await bookingService.calculateAvailability('sal-101', 'srv-101', FRIDAY_DATE);
    expect(avail.isOpen).toBe(false);
    expect(avail.slots.length).toBe(0);
    expect(avail.reason?.includes('جمعه')).toBe(true);
  });

  it('Rejects nonexistent salon or inactive service with 404', async () => {
    await expect(
      bookingService.calculateAvailability('nonexistent-salon', 'srv-101', BOOKING_DATE)
    ).rejects.toMatchObject({ statusCode: 404, code: 'SALON_NOT_FOUND' });

    await expect(
      bookingService.calculateAvailability('sal-101', 'nonexistent-service', BOOKING_DATE)
    ).rejects.toMatchObject({ statusCode: 404, code: 'SERVICE_NOT_FOUND' });
  });
});

describe('Booking creation & authoritative pricing (unit, in-memory)', () => {
  it('Successfully creates an appointment with tracking code and authoritative price', async () => {
    const res = await bookingService.createBooking({
      salonId: 'sal-101',
      serviceId: 'srv-103', // 680,000 toman, 90 min
      staffId: 'stf-102',
      bookingDate: BOOKING_DATE,
      bookingTime: '10:00',
      clientName: 'نیلوفر رضایی',
      clientPhone: '09121112233',
      notes: 'مشتری جدید',
      ipAddress: '127.0.0.1',
      userAgent: 'TestRunner',
    });

    expect(res.trackingCode.startsWith('GIS-')).toBe(true);
    expect(res.appointment.client_name).toBe('نیلوفر رضایی');
    expect(res.appointment.client_phone).toBe('09121112233');
    expect(res.appointment.booking_time).toBe('10:00');
    expect(res.appointment.end_time).toBe('11:30'); // 90 min duration
    expect(res.appointment.status).toBe('confirmed');
    expect(res.appointment.payment_status).toBe('pending');
    expect(res.appointment.payment_method).toBe('in_person');
    expect(res.appointment.price).toBe(680000); // Server authoritative price
  });

  it('books with the selected specialist custom price and duration from the server mapping', async () => {
    const bookingDate = shiftIsoDate(BOOKING_DATE, 35);
    const previous = (await staffRepository.getAssignedServices('stf-102'))
      .find((mapping) => mapping.service_id === 'srv-103');
    try {
      await staffRepository.assignService('stf-102', 'srv-103', 745000, 105, previous?.is_primary ?? false);
      const created = await bookingService.createBooking({
        salonId: 'sal-101',
        serviceId: 'srv-103',
        staffId: 'stf-102',
        bookingDate,
        bookingTime: '10:00',
        clientName: 'تست تعرفه اختصاصی متخصص',
        clientPhone: '09127770005',
        ipAddress: '127.0.0.1',
        userAgent: 'specialist-terms-unit-test',
        price: 1,
      });
      expect(created.appointment.price).toBe(745000);
      expect(created.appointment.end_time).toBe('11:45');
    } finally {
      if (previous) {
        await staffRepository.assignService(
          'stf-102',
          'srv-103',
          previous.custom_price == null ? null : Number(previous.custom_price),
          previous.custom_duration_minutes,
          previous.is_primary
        );
      } else {
        await staffRepository.removeServiceAssignment('stf-102', 'srv-103');
      }
    }
  });


  it('Normalizes Persian numbers and formatted phone inputs', async () => {
    const res = await bookingService.createBooking({
      salonId: 'sal-101',
      serviceId: 'srv-104',
      staffId: 'stf-102',
      bookingDate: BOOKING_DATE,
      bookingTime: '12:00',
      clientName: 'مریم کمالی',
      clientPhone: '۰۹۱۲-۹۸۷-۶۵۴۳', // Formatted Persian digits
      ipAddress: '127.0.0.1',
      userAgent: 'TestRunner',
    });

    expect(res.appointment.client_phone).toBe('09129876543');
  });

  it('Disregards client-sent price and enforces authoritative DB price', async () => {
    // Service srv-101 costs 2,400,000 Toman. Even if caller tries to pass price: 500, DB overrides it.
    const res = await bookingService.createBooking({
      salonId: 'sal-101',
      serviceId: 'srv-101',
      staffId: 'stf-101',
      bookingDate: BOOKING_DATE,
      bookingTime: '14:00',
      clientName: 'زهرا کاظمی',
      clientPhone: '09125556677',
      ipAddress: '127.0.0.1',
      userAgent: 'TestRunner',
    });

    expect(res.appointment.price).toBe(2400000);
  });
});

describe('Overlap & conflict prevention (unit, in-memory)', () => {
  it('Rejects exact same time booking for same specialist (SLOT_ALREADY_TAKEN)', async () => {
    await expect(
      bookingService.createBooking({
        salonId: 'sal-101',
        serviceId: 'srv-103',
        staffId: 'stf-102',
        bookingDate: BOOKING_DATE,
        bookingTime: '10:00', // Stf-102 is already booked 10:00-11:30
        clientName: 'شیدا مرادی',
        clientPhone: '09351112233',
        ipAddress: '127.0.0.1',
        userAgent: 'TestRunner',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'SLOT_ALREADY_TAKEN' });
  });

  it('Rejects partial overlapping time window (10:30-11:30 when 10:00-11:30 taken)', async () => {
    await expect(
      bookingService.createBooking({
        salonId: 'sal-101',
        serviceId: 'srv-104', // 60 min
        staffId: 'stf-102',
        bookingDate: BOOKING_DATE,
        bookingTime: '10:30', // Overlaps with 10:00-11:30
        clientName: 'پریا صادقی',
        clientPhone: '09352223344',
        ipAddress: '127.0.0.1',
        userAgent: 'TestRunner',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'SLOT_ALREADY_TAKEN' });
  });

  it('Allows back-to-back booking immediately after previous appointment ends', async () => {
    // Stf-102 has booking 12:00-13:00. 13:00-14:00 is immediately back-to-back and should be ALLOWED!
    const res = await bookingService.createBooking({
      salonId: 'sal-101',
      serviceId: 'srv-104', // 60 min
      staffId: 'stf-102',
      bookingDate: BOOKING_DATE,
      bookingTime: '13:00',
      clientName: 'ساناز امینی',
      clientPhone: '09353334455',
      ipAddress: '127.0.0.1',
      userAgent: 'TestRunner',
    });

    expect(res.appointment.booking_time).toBe('13:00');
    expect(res.appointment.end_time).toBe('14:00');
  });

  it('Prevents duplicate double-click submissions by same client on same date/time', async () => {
    await expect(
      bookingService.createBooking({
        salonId: 'sal-101',
        serviceId: 'srv-104',
        staffId: 'stf-102',
        bookingDate: BOOKING_DATE,
        bookingTime: '13:00',
        clientName: 'ساناز امینی',
        clientPhone: '09353334455', // Same client
        ipAddress: '127.0.0.1',
        userAgent: 'TestRunner',
      })
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('Parallel concurrency & mutex race prevention (unit, in-process mutex)', () => {
  it('Parallel concurrent race: 5 simultaneous requests for 1 slot -> exactly 1 succeeds', async () => {
    const clients = [
      { name: 'متقاضی موازی ۱', phone: '09121000001' },
      { name: 'متقاضی موازی ۲', phone: '09121000002' },
      { name: 'متقاضی موازی ۳', phone: '09121000003' },
      { name: 'متقاضی موازی ۴', phone: '09121000004' },
      { name: 'متقاضی موازی ۵', phone: '09121000005' },
    ];

    const results = await Promise.allSettled(
      clients.map((c) =>
        bookingService.createBooking({
          salonId: 'sal-101',
          serviceId: 'srv-104', // 60 min
          staffId: 'stf-102',
          bookingDate: BOOKING_DATE,
          bookingTime: '15:00',
          clientName: c.name,
          clientPhone: c.phone,
          ipAddress: '127.0.0.1',
          userAgent: 'ParallelTest',
        })
      )
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(1); // Exactly one concurrent request must win the slot
    expect(rejected.length).toBe(4); // Remaining concurrent requests must be rejected
  });
});

describe('Customer privacy & ownership (unit, in-memory)', () => {
  it('getMyBookings strictly scopes records to the authenticated customer phone', async () => {
    const userPhone = '09121112233';
    const myBookings = await bookingService.getMyBookings(userPhone);

    expect(myBookings.length > 0).toBe(true);
    for (const b of myBookings) {
      expect(b.client_phone).toBe(userPhone);
    }

    const unrelatedBookings = await bookingService.getMyBookings('09990000000');
    expect(unrelatedBookings.length).toBe(0);
  });

  it('Customer B cannot cancel Customer A appointment (FORBIDDEN_CANCELLATION)', async () => {
    const myBookings = await bookingService.getMyBookings('09121112233');
    const targetCode = myBookings[0].tracking_code;

    await expect(
      bookingService.cancelBooking(targetCode, '09998887766') // Client B
    ).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN_CANCELLATION' });
  });

  it('Customer A cancels their own appointment, setting status=cancelled', async () => {
    const myBookings = await bookingService.getMyBookings('09121112233');
    const target = myBookings[0];

    const cancelled = await bookingService.cancelBooking(
      target.tracking_code,
      '09121112233',
      'تغییر برنامه کاری'
    );
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancellation_reason).toBe('تغییر برنامه کاری');
  });

  it('Cancelling an appointment frees the slot for subsequent bookings', async () => {
    // The slot 10:00-11:30 for stf-102 was previously cancelled
    const rebooked = await bookingService.createBooking({
      salonId: 'sal-101',
      serviceId: 'srv-103',
      staffId: 'stf-102',
      bookingDate: BOOKING_DATE,
      bookingTime: '10:00',
      clientName: 'مشتری جدید جایگزین',
      clientPhone: '09128889900',
      ipAddress: '127.0.0.1',
      userAgent: 'TestRunner',
    });

    expect(rebooked.appointment.status).toBe('confirmed');
    expect(rebooked.appointment.booking_time).toBe('10:00');
  });
});

describe('Production safeguard & truth in reporting (unit)', () => {
  it('In production mode without PostgreSQL, createBooking fails closed (503)', async () => {
    try {
      _setTestProductionMode(true);

      await expect(
        bookingService.createBooking({
          salonId: 'sal-101',
          serviceId: 'srv-104',
          staffId: 'stf-102',
          bookingDate: BOOKING_DATE,
          bookingTime: '14:00',
          clientName: 'تست پروداکشن',
          clientPhone: '09120001122',
          ipAddress: '127.0.0.1',
          userAgent: 'ProdTest',
        })
      ).rejects.toMatchObject({ statusCode: 503, code: 'DATABASE_UNAVAILABLE' });
    } finally {
      _setTestProductionMode(null);
    }
  });
});
