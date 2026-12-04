/**
 * NobatAra PostgreSQL Booking Concurrency Tests (CATEGORY: database/real-PostgreSQL)
 *
 * Proves the real booking race behavior against actual PostgreSQL transactions:
 *  - exact-slot race: 5 parallel createBooking calls → exactly 1 wins
 *    (uq_staff_slot unique constraint + transaction-scoped advisory lock)
 *  - partial-overlap race (R7 regression): 2 parallel bookings with
 *    overlapping-but-different start times and NO pre-existing rows → exactly 1
 *    wins (this is what the advisory xact lock + FOR UPDATE hardening guarantees;
 *    under plain READ COMMITTED both transactions could pass the overlap check)
 *
 * SKIPPED/BLOCKED honestly when TEST_DATABASE_URL is not configured.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { DB_TESTS_ENABLED, initDatabaseUnderTest, type DbUnderTest } from './_setup.ts';
import { nextTehranSaturday, shiftIsoDate } from '../helpers/bookingDates.ts';

let db: DbUnderTest;
const BOOKING_DATE = nextTehranSaturday();
const FRIDAY_DATE = shiftIsoDate(BOOKING_DATE, -1);
const LEGACY_BOOKING_DATE = shiftIsoDate(BOOKING_DATE, 7);
const DASHBOARD_BOOKING_DATE = shiftIsoDate(BOOKING_DATE, 14);

describe.skipIf(!DB_TESTS_ENABLED)('PostgreSQL booking concurrency (real transactions)', () => {
  beforeAll(async () => {
    db = await initDatabaseUnderTest();
  }, 120_000);

  afterAll(async () => {
    if (db) {
      await db.cleanup();
      await db.raw.end();
    }
  });

  it('batch service-assignment lookup returns only mapped staff and handles an empty roster', async () => {
    const assigned = await db.staffRepository.findAssignedStaffIds(
      [db.fixtures.staffId, 't3-stf-unassigned'],
      db.fixtures.serviceId
    );

    expect([...assigned]).toEqual([db.fixtures.staffId]);
    expect(await db.staffRepository.findAssignedStaffIds([], db.fixtures.serviceId)).toEqual(new Set());
  });

  it('availability ignores only the appointment being edited', async () => {
    const date = shiftIsoDate(BOOKING_DATE, 56);
    const created = await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate: date,
      bookingTime: '11:00',
      clientName: 'تست ظرفیت نوبت جاری',
      clientPhone: '09370000600',
      ipAddress: '127.0.0.1',
      userAgent: 'availability-exclusion-db-test',
    });

    const occupied = await db.bookingService.calculateAvailability(
      db.fixtures.salonId,
      db.fixtures.serviceId,
      date,
      db.fixtures.staffId
    );
    const forEditing = await db.bookingService.calculateAvailability(
      db.fixtures.salonId,
      db.fixtures.serviceId,
      date,
      db.fixtures.staffId,
      created.appointment.id
    );

    expect(occupied.slots.find((slot: any) => slot.time === '11:00')?.available).toBe(false);
    expect(forEditing.slots.find((slot: any) => slot.time === '11:00')).toMatchObject({
      available: true,
      staffId: db.fixtures.staffId,
    });
  });

  it('booking without a selected specialist chooses a service-assigned active specialist', async () => {
    const created = await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      bookingDate: BOOKING_DATE,
      bookingTime: '17:00',
      clientName: 'رزرو بدون انتخاب متخصص',
      clientPhone: '09370000601',
      ipAddress: '127.0.0.1',
      userAgent: 'batch-eligibility-test',
    });

    expect(created.appointment.staff_id).toBe(db.fixtures.staffId);
  });

  it('exact duplicate lookup checks only the active client/salon/service/date/time key', async () => {
    const phone = '09370000602';
    await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate: BOOKING_DATE,
      bookingTime: '19:00',
      clientName: 'مشتری بررسی رزرو تکراری',
      clientPhone: phone,
      ipAddress: '127.0.0.1',
      userAgent: 'duplicate-lookup-test',
    });

    expect(await db.appointmentRepository.hasDuplicateClientBooking(
      phone,
      db.fixtures.salonId,
      db.fixtures.serviceId,
      BOOKING_DATE,
      '19:00'
    )).toBe(true);
    expect(await db.appointmentRepository.hasDuplicateClientBooking(
      phone,
      db.fixtures.salonId,
      db.fixtures.serviceId,
      BOOKING_DATE,
      '19:30'
    )).toBe(false);
    expect(await db.appointmentRepository.hasDuplicateClientBooking(
      phone,
      db.fixtures.salonId,
      db.fixtures.service2Id,
      BOOKING_DATE,
      '19:00'
    )).toBe(false);
  });

  it('dashboard query returns every target-day row and only the next 10 upcoming rows', async () => {
    // The previous dashboard path used findBySalonId()'s default 100-row page,
    // which silently truncated daily counts on busy salons.
    await db.raw.query(
      `INSERT INTO appointments (
         id, tracking_code, salon_id, service_id, staff_id,
         client_name, client_phone, booking_date, booking_date_greg,
         booking_time, end_time, price, payment_method, payment_status, status, is_demo
       )
       SELECT
         't3-dashboard-' || slot::text,
         'T3-DASH-' || slot::text,
         $1, $2, $3,
         'مشتری داشبورد ' || slot::text,
         '0937000' || LPAD(slot::text, 4, '0'),
         $4::date::text, $4::date,
         TO_CHAR(TIME '00:00' + slot * INTERVAL '1 minute', 'HH24:MI'),
         TO_CHAR(TIME '00:00' + (slot + 30) * INTERVAL '1 minute', 'HH24:MI'),
         10000, 'in_person', 'pending', 'pending', FALSE
       FROM generate_series(0, 104) AS slot`,
      [db.fixtures.salonId, db.fixtures.serviceId, db.fixtures.staffId, DASHBOARD_BOOKING_DATE]
    );

    const dashboard = await db.appointmentRepository.findDashboardAppointments(
      db.fixtures.salonId,
      DASHBOARD_BOOKING_DATE,
      '00:00'
    );

    expect(dashboard.todayAppointments).toHaveLength(105);
    expect(dashboard.upcomingAppointments).toHaveLength(10);
    expect(dashboard.upcomingAppointments.map((appointment: any) => appointment.booking_time)).toEqual(
      Array.from({ length: 10 }, (_, minute) =>
        `00:${String(minute).padStart(2, '0')}`
      )
    );
    
    const searchFilter = {
      startDate: DASHBOARD_BOOKING_DATE,
      endDate: DASHBOARD_BOOKING_DATE,
      search: 'مشتری داشبورد 104',
      limit: 1,
      offset: 0,
    };
    const searched = await db.appointmentRepository.findBySalonId(db.fixtures.salonId, searchFilter);
    const searchedTotal = await db.appointmentRepository.countBySalonId(db.fixtures.salonId, searchFilter);
    expect(searched).toHaveLength(1);
    expect(searched[0].client_name).toBe('مشتری داشبورد 104');
    expect(searchedTotal).toBe(1);

  });

  it('exact-slot race: 5 simultaneous createBooking calls for one slot → exactly 1 succeeds', async () => {
    const phoneBases = ['09370000201', '09370000202', '09370000203', '09370000204', '09370000205'];

    const results = await Promise.allSettled(
      phoneBases.map((phone, i) =>
        db.bookingService.createBooking({
          salonId: db.fixtures.salonId,
          serviceId: db.fixtures.serviceId,
          staffId: db.fixtures.staffId,
          bookingDate: BOOKING_DATE,
          bookingTime: '15:00',
          clientName: `متقاضی موازی ${i + 1}`,
          clientPhone: phone,
          ipAddress: '127.0.0.1',
          userAgent: 'pg-race-test',
        })
      )
    );

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(4);

    // Losing requests must fail with the structured booking conflict, not crash
    for (const r of rejected) {
      expect((r as PromiseRejectedResult).reason?.code).toBe('SLOT_ALREADY_TAKEN');
    }

    // Exactly one row persisted for that slot
    const persisted = await db.raw.query(
      `SELECT COUNT(*)::int AS c FROM appointments WHERE salon_id = $1 AND staff_id = $2 AND booking_date = $3 AND booking_time = '15:00' AND status <> 'cancelled'`,
      [db.fixtures.salonId, db.fixtures.staffId, BOOKING_DATE]
    );
    expect(persisted.rows[0].c).toBe(1);
  });

  it('R7 regression: parallel partial-overlap bookings with no prior rows → exactly 1 succeeds', async () => {
    // Two bookings that overlap (10:00-11:00 vs 10:30-11:30) created CONCURRENTLY.
    // Neither exists beforehand, so the unique constraint alone cannot prevent
    // the double-booking; the advisory xact lock + FOR UPDATE serialization must.
    const results = await Promise.allSettled([
      db.bookingService.createBooking({
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId,
        staffId: db.fixtures.staffId,
        bookingDate: BOOKING_DATE,
        bookingTime: '10:00',
        clientName: 'متقاضی همپوشان اول',
        clientPhone: '09370000301',
        ipAddress: '127.0.0.1',
        userAgent: 'pg-overlap-race-a',
      }),
      db.bookingService.createBooking({
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId,
        staffId: db.fixtures.staffId,
        bookingDate: BOOKING_DATE,
        bookingTime: '10:30',
        clientName: 'متقاضی همپوشان دوم',
        clientPhone: '09370000302',
        ipAddress: '127.0.0.1',
        userAgent: 'pg-overlap-race-b',
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect((rejected[0] as PromiseRejectedResult).reason?.code).toBe('SLOT_ALREADY_TAKEN');

    // And exactly ONE of the two overlapping attempts persisted — which one
    // wins the advisory-lock race is scheduler-dependent, so the assertion is
    // membership, not identity (Phase 18: the previous '10:00'-only check was
    // a nondeterministic over-specification).
    const persisted = await db.raw.query(
      `SELECT booking_time, end_time FROM appointments WHERE salon_id = $1 AND staff_id = $2 AND booking_date = $3 AND status <> 'cancelled' AND booking_time IN ('10:00', '10:30')`,
      [db.fixtures.salonId, db.fixtures.staffId, BOOKING_DATE]
    );
    expect(persisted.rows.length).toBe(1);
    expect(['10:00', '10:30']).toContain(persisted.rows[0].booking_time);
  });
});

describe.skipIf(!DB_TESTS_ENABLED)('PostgreSQL booking rules & rollback (Phase 09, real DB)', () => {
  beforeAll(async () => {
    db = await initDatabaseUnderTest();
  }, 120_000);

  afterAll(async () => {
    if (db) {
      await db.cleanup();
      await db.raw.end();
    }
  });

  it('different service durations produce overlapping intervals that conflict', async () => {
    // t3-srv-1 = 60 min, t3-srv-2 = 90 min. 10:00-11:00 then 10:30 (90min) overlaps.
    await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate: BOOKING_DATE,
      bookingTime: '10:00',
      clientName: 'مدت ۶۰ دقیقه',
      clientPhone: '09370000501',
      ipAddress: '127.0.0.1',
      userAgent: 'duration-probe',
    });

    await expect(
      db.bookingService.createBooking({
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.service2Id,
        staffId: db.fixtures.staffId,
        bookingDate: BOOKING_DATE,
        bookingTime: '10:30',
        clientName: 'مدت ۹۰ دقیقه',
        clientPhone: '09370000502',
        ipAddress: '127.0.0.1',
        userAgent: 'duration-probe',
      })
    ).rejects.toMatchObject({ code: 'SLOT_ALREADY_TAKEN' });
  });

  it('uses specialist-specific price and duration in availability and PostgreSQL booking snapshots', async () => {
    const previous = (await db.staffRepository.getAssignedServices(db.fixtures.staffId))
      .find((mapping: any) => mapping.service_id === db.fixtures.serviceId);
    const availabilityDate = shiftIsoDate(BOOKING_DATE, 21);
    const bookingDate = shiftIsoDate(BOOKING_DATE, 28);

    try {
      await db.staffRepository.assignService(
        db.fixtures.staffId,
        db.fixtures.serviceId,
        725000,
        95,
        previous?.is_primary ?? false
      );

      const availability = await db.bookingService.calculateAvailability(
        db.fixtures.salonId,
        db.fixtures.serviceId,
        availabilityDate,
        db.fixtures.staffId
      );
      const firstAvailable = availability.slots.find((slot: any) => slot.available);
      expect(firstAvailable).toMatchObject({
        staffId: db.fixtures.staffId,
        price: 725000,
        durationMinutes: 95,
        endTime: '08:35',
      });

      const created = await db.bookingService.createBooking({
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId,
        staffId: db.fixtures.staffId,
        bookingDate,
        bookingTime: '08:00',
        clientName: 'رزرو با تعرفه اختصاصی',
        clientPhone: '09370000520',
        ipAddress: '127.0.0.1',
        userAgent: 'specialist-terms-db-test',
        price: 1,
      });
      expect(Number(created.appointment.price)).toBe(725000);
      expect(created.appointment.end_time).toBe('09:35');
    } finally {
      if (previous) {
        await db.staffRepository.assignService(
          db.fixtures.staffId,
          db.fixtures.serviceId,
          previous.custom_price == null ? null : Number(previous.custom_price),
          previous.custom_duration_minutes,
          previous.is_primary
        );
      } else {
        await db.staffRepository.removeServiceAssignment(db.fixtures.staffId, db.fixtures.serviceId);
      }
    }
  });

  it('legacy appointments with a null end_time still block the 60-minute default interval', async () => {
    const legacy = await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate: LEGACY_BOOKING_DATE,
      bookingTime: '10:00',
      clientName: 'نوبت قدیمی بدون ساعت پایان',
      clientPhone: '09370000511',
      ipAddress: '127.0.0.1',
      userAgent: 'legacy-null-end-time-probe',
    });

    await db.raw.query('UPDATE appointments SET end_time = NULL WHERE id = $1', [
      legacy.appointment.id,
    ]);

    await expect(
      db.bookingService.createBooking({
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId,
        staffId: db.fixtures.staffId,
        bookingDate: LEGACY_BOOKING_DATE,
        bookingTime: '10:30',
        clientName: 'متقاضی بازه هم‌پوشان',
        clientPhone: '09370000512',
        ipAddress: '127.0.0.1',
        userAgent: 'legacy-null-end-time-probe',
      })
    ).rejects.toMatchObject({ code: 'SLOT_ALREADY_TAKEN' });
  });

  it('fail-safe: bookings without configured working hours are rejected', async () => {
    await db.salonRepository.create({
      id: 't3-salon-nohours', slug: 't3-nohours', name: 'سالن بدون ساعات کاری',
      ownerName: 'تست', phone: '09370000003', province: 'تهران', city: 'تهران',
      address: 'تهران', status: 'active', planExpiry: new Date('2027-01-01'),
    }).catch(() => {});
    await db.serviceRepository.create({
      id: 't3-srv-nohours', salonId: 't3-salon-nohours', name: 'خدمت بدون برنامه',
      category: 'hair', categoryLabel: 'مو', price: 100000, durationMinutes: 30, isActive: true,
    }).catch(() => {});
    await db.staffRepository.create({
      id: 't3-stf-nohours', salonId: 't3-salon-nohours', name: 'متخصص بدون برنامه',
      phone: '09370000004', role: 'متخصص', specialty: '', rating: 4, isActive: true,
    }).catch(() => {});
    await db.staffRepository.assignService('t3-stf-nohours', 't3-srv-nohours');

    await expect(
      db.bookingService.createBooking({
        salonId: 't3-salon-nohours',
        serviceId: 't3-srv-nohours',
        staffId: 't3-stf-nohours',
        bookingDate: BOOKING_DATE,
        bookingTime: '10:00',
        clientName: 'بدون برنامه',
        clientPhone: '09370000503',
        ipAddress: '127.0.0.1',
        userAgent: 'failsafe-probe',
      })
    ).rejects.toMatchObject({ code: 'WORKING_HOURS_NOT_CONFIGURED' });

    await db.raw.query(`DELETE FROM staff_services WHERE staff_id = 't3-stf-nohours'`);
    await db.raw.query(`DELETE FROM staff WHERE id = 't3-stf-nohours'`);
    await db.raw.query(`DELETE FROM services WHERE id = 't3-srv-nohours'`);
    await db.raw.query(`DELETE FROM salons WHERE id = 't3-salon-nohours'`);
  });

  it('rejects past dates (PAST_DATE_NOT_ALLOWED)', async () => {
    await expect(
      db.bookingService.createBooking({
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId,
        staffId: db.fixtures.staffId,
        bookingDate: '2020-01-01',
        bookingTime: '10:00',
        clientName: 'تاریخ گذشته',
        clientPhone: '09370000504',
        ipAddress: '127.0.0.1',
        userAgent: 'past-probe',
      })
    ).rejects.toMatchObject({ code: 'PAST_DATE_NOT_ALLOWED' });
  });

  it('a holiday exception blocks bookings for that date', async () => {
    const holidayDate = shiftIsoDate(BOOKING_DATE, 6); // future Friday, independent of today's clock
    await db.salonRepository.addAvailabilityException({
      salonId: db.fixtures.salonId,
      startDate: holidayDate,
      endDate: holidayDate,
      reason: 'تعطیلی آزمایشی فاز ۹',
      exceptionType: 'holiday',
      isAvailable: false,
    });

    await expect(
      db.bookingService.createBooking({
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId,
        staffId: db.fixtures.staffId,
        bookingDate: holidayDate,
        bookingTime: '10:00',
        clientName: 'روز تعطیل',
        clientPhone: '09370000506',
        ipAddress: '127.0.0.1',
        userAgent: 'holiday-probe',
      })
    ).rejects.toMatchObject({ code: 'SCHEDULE_EXCEPTION_BLOCKED' });

    const all = await db.salonRepository.getAllAvailabilityExceptions(db.fixtures.salonId);
    for (const e of all) {
      if (e.reason === 'تعطیلی آزمایشی فاز ۹') {
        await db.salonRepository.deleteAvailabilityException(db.fixtures.salonId, e.id);
      }
    }
  });

  it('a failed booking never double-burns the grant; slot conflicts reject cleanly', async () => {
    const { bookingGrantService } = await import('../../server/services/auth/bookingGrantService.ts');
    const { token } = await bookingGrantService.issueGrant('09370000507');

    const created = await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate: BOOKING_DATE,
      bookingTime: '16:00',
      clientName: 'دارنده مجوز',
      clientPhone: '09370000507',
      ipAddress: '127.0.0.1',
      userAgent: 'rollback-probe',
      bookingGrant: token,
    });
    expect(created.trackingCode).toBeTruthy();

    // Replaying the CONSUMED grant is rejected before any slot evaluation —
    // the grant gate precedes business validation (Phase 18: the previous
    // expectation of SLOT_ALREADY_TAKEN contradicted the Phase 08 contract).
    await expect(
      db.bookingService.createBooking({
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId,
        staffId: db.fixtures.staffId,
        bookingDate: BOOKING_DATE,
        bookingTime: '16:00',
        clientName: 'دارنده مجوز',
        clientPhone: '09370000507',
        ipAddress: '127.0.0.1',
        userAgent: 'rollback-probe',
        bookingGrant: token,
      })
    ).rejects.toMatchObject({ code: 'BOOKING_GRANT_ALREADY_USED' });

    // The rollback contract proper: a FRESH grant presented to a conflicting
    // slot fails with SLOT_ALREADY_TAKEN and must remain usable — consumption
    // happens inside the booking transaction, so the failed booking rolls it
    // back instead of burning it.
    const { token: freshToken } = await bookingGrantService.issueGrant('09370000509');
    await expect(
      db.bookingService.createBooking({
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId,
        staffId: db.fixtures.staffId,
        bookingDate: BOOKING_DATE,
        bookingTime: '16:00',
        clientName: 'دارنده مجوز تازه',
        clientPhone: '09370000509',
        ipAddress: '127.0.0.1',
        userAgent: 'rollback-probe-fresh',
        bookingGrant: freshToken,
      })
    ).rejects.toMatchObject({ code: 'SLOT_ALREADY_TAKEN' });

    // The fresh grant SURVIVED the failed booking — explicit proof that a
    // failed booking never double-burns a grant.
    const stillUsable = await bookingGrantService.consumeGrant(freshToken, '09370000509');
    expect(stillUsable.consumed_at).toBeTruthy();

    await expect(
      bookingGrantService.consumeGrant(token, '09370000507')
    ).rejects.toMatchObject({ code: 'BOOKING_GRANT_ALREADY_USED' });
  });

  it('updates the appointment price and duration snapshot when it moves to another specialist', async () => {
    const targetStaffId = 't3-stf-price-target';
    const bookingDate = shiftIsoDate(BOOKING_DATE, 35);
    const created = await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate,
      bookingTime: '08:00',
      clientName: 'رزرو برای تغییر متخصص',
      clientPhone: '09370000521',
      ipAddress: '127.0.0.1',
      userAgent: 'specialist-reschedule-db-test',
    });

    await db.staffRepository.create({
      id: targetStaffId,
      salonId: db.fixtures.salonId,
      name: 'متخصص با تعرفه متفاوت',
      phone: '09370000012',
      role: 'متخصص',
      specialty: 'تست تعرفه',
      rating: 4.5,
      isActive: true,
    });
    await db.staffRepository.assignService(targetStaffId, db.fixtures.serviceId, 910000, 85, false);

    const moved = await db.bookingService.rescheduleAppointment({
        salonId: db.fixtures.salonId,
        appointmentId: created.appointment.id,
        newDate: bookingDate,
        newTime: '12:00',
        newStaffId: targetStaffId,
        actorName: 'مدیر تست',
      });
    expect(moved.staff_id).toBe(targetStaffId);
    expect(Number(moved.price)).toBe(910000);
    expect(moved.end_time).toBe('13:25');
    // The shared test cleanup removes the moved appointment before the target staff row.
  });

  it('concurrent reschedules to the same slot: exactly one wins (advisory lock in tx)', async () => {
    const a = await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate: BOOKING_DATE,
      bookingTime: '12:00',
      clientName: 'جابجایی الف',
      clientPhone: '09370000508',
      ipAddress: '127.0.0.1',
      userAgent: 'resched-race',
    });
    const b = await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate: BOOKING_DATE,
      bookingTime: '13:00',
      clientName: 'جابجایی ب',
      clientPhone: '09370000509',
      ipAddress: '127.0.0.1',
      userAgent: 'resched-race',
    });

    const results = await Promise.allSettled([
      db.bookingService.rescheduleAppointment({
        salonId: db.fixtures.salonId,
        appointmentId: a.appointment.id,
        newDate: BOOKING_DATE,
        newTime: '18:00',
        actorName: 'مدیر تست',
      }),
      db.bookingService.rescheduleAppointment({
        salonId: db.fixtures.salonId,
        appointmentId: b.appointment.id,
        newDate: BOOKING_DATE,
        newTime: '18:00',
        actorName: 'مدیر تست',
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    expect((rejected[0] as PromiseRejectedResult).reason?.code).toBe('SLOT_ALREADY_TAKEN');
  });
  it('does not reschedule an appointment after it reaches a terminal no-show status', async () => {
    const bookingDate = shiftIsoDate(BOOKING_DATE, 70);
    const created = await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate,
      bookingTime: '09:00',
      clientName: 'رزرو برای آزمون عدم حضور',
      clientPhone: '09370000620',
      ipAddress: '127.0.0.1',
      userAgent: 'terminal-reschedule-test',
    });

    await db.appointmentRepository.updateStatus(
      created.appointment.id,
      'no_show',
      'مدیر تست',
      'عدم حضور'
    );

    await expect(
      db.bookingService.rescheduleAppointment({
        salonId: db.fixtures.salonId,
        appointmentId: created.appointment.id,
        newDate: shiftIsoDate(bookingDate, 7),
        newTime: '10:00',
        actorName: 'مدیر تست',
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'RESCHEDULE_NOT_ALLOWED' });

    const unchanged = await db.appointmentRepository.findById(created.appointment.id);
    expect(unchanged).toMatchObject({
      status: 'no_show',
      booking_date_greg: bookingDate,
      booking_time: '09:00',
    });
  });

  it('repository re-checks terminal status inside the reschedule transaction', async () => {
    const bookingDate = shiftIsoDate(BOOKING_DATE, 77);
    const created = await db.bookingService.createBooking({
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      bookingDate,
      bookingTime: '10:00',
      clientName: 'رزرو برای آزمون وضعیت نهایی',
      clientPhone: '09370000621',
      ipAddress: '127.0.0.1',
      userAgent: 'repository-terminal-reschedule-test',
    });

    await db.appointmentRepository.updateStatus(
      created.appointment.id,
      'cancelled',
      'مدیر تست',
      'لغو آزمون'
    );

    await expect(
      db.appointmentRepository.reschedule(
        created.appointment.id,
        shiftIsoDate(bookingDate, 7),
        '11:00',
        '12:00',
        db.fixtures.staffId,
        'مدیر تست'
      )
    ).rejects.toMatchObject({ statusCode: 409, code: 'RESCHEDULE_NOT_ALLOWED' });

    const unchanged = await db.appointmentRepository.findById(created.appointment.id);
    expect(unchanged).toMatchObject({
      status: 'cancelled',
      booking_date_greg: bookingDate,
      booking_time: '10:00',
    });
  });

});
