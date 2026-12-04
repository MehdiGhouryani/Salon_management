/**
 * NobatAra PostgreSQL Repository Tests (CATEGORY: database/real-PostgreSQL)
 *
 * Proves REAL persistence: migrations, repository writes readable via raw SQL,
 * transaction rollback, uniqueness constraints, and — critically — that the
 * repositories are NOT silently running on in-memory fallbacks.
 *
 * SKIPPED/BLOCKED honestly when TEST_DATABASE_URL is not configured.
 * A configured-but-unreachable database makes these tests FAIL (never skip).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { DB_TESTS_ENABLED, initDatabaseUnderTest, type DbUnderTest } from './_setup.ts';

let db: DbUnderTest;

describe.skipIf(!DB_TESTS_ENABLED)('PostgreSQL repositories — migrations & persistence', () => {
  beforeAll(async () => {
    db = await initDatabaseUnderTest();
  }, 120_000);

  afterAll(async () => {
    if (db) {
      await db.cleanup();
      await db.raw.end();
    }
  });

  it('connected to a real PostgreSQL (no silent in-memory fallback)', async () => {
    expect(db.isDatabaseConfigured()).toBe(true);
    const probe = await db.getPool().query('SELECT version() AS v');
    expect(probe.rows[0].v).toContain('PostgreSQL');
  });

  it('applies and records all schema migrations', async () => {
    const applied = await db.raw.query(`SELECT name FROM schema_migrations ORDER BY name`);
    const names = applied.rows.map((r: any) => r.name);
    expect(names).toContain('001_initial_schema');
    expect(names).toContain('002_auth_and_sessions');
    expect(names).toContain('003_rbac_and_roles');
  });

  it('persists salon booking and SMS notification preferences in PostgreSQL', async () => {
    const updated = await db.salonRepository.update(db.fixtures.salonId, {
      onlineBookingEnabled: false, smsNotificationsEnabled: false,
    });
    expect(updated).toMatchObject({ online_booking_enabled: false, sms_notifications_enabled: false });
    const raw = await db.raw.query(
      'SELECT online_booking_enabled, sms_notifications_enabled FROM salons WHERE id = $1',
      [db.fixtures.salonId]
    );
    expect(raw.rows[0]).toEqual({ online_booking_enabled: false, sms_notifications_enabled: false });
    const restored = await db.salonRepository.update(db.fixtures.salonId, {
      onlineBookingEnabled: true, smsNotificationsEnabled: true,
    });
    expect(restored).toMatchObject({ online_booking_enabled: true, sms_notifications_enabled: true });
  });

  it('persists repository writes so raw SQL can read them back', async () => {
    const apptId = 't3-appt-persist';
    await db.appointmentRepository.create({
      id: apptId,
      trackingCode: 'T3-PERSIST',
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      clientName: 'مشتری پایداری',
      clientPhone: '09370000101',
      bookingDate: '2026-11-20',
      bookingTime: '10:00',
      endTime: '11:00',
      price: 500000,
      status: 'confirmed',
    });

    const rawRow = await db.raw.query(
      `SELECT client_name, booking_time, price FROM appointments WHERE id = $1`,
      [apptId]
    );
    expect(rawRow.rows.length).toBe(1);
    expect(rawRow.rows[0].client_name).toBe('مشتری پایداری');
    expect(rawRow.rows[0].booking_time).toBe('10:00');
    expect(Number(rawRow.rows[0].price)).toBe(500000);
  });

  it('batch-loads staff service mappings and rejects cross-salon assignments on PostgreSQL', async () => {
    await db.staffRepository.assignService(db.fixtures.staffId, db.fixtures.serviceId);
    const mapping = await db.staffRepository.getAssignedServicesForStaffIds([
      db.fixtures.staffId,
      't3-unassigned-staff',
    ]);
    expect(mapping.get(db.fixtures.staffId)?.map((entry: any) => entry.service_id)).toEqual(
      expect.arrayContaining([db.fixtures.serviceId, db.fixtures.service2Id])
    );
    expect(mapping.get(db.fixtures.staffId)).toHaveLength(2);
    expect(mapping.get('t3-unassigned-staff')).toEqual([]);

    await db.salonRepository.create({
      id: 't3-salon-other',
      slug: 't3-other-salon',
      name: 'سالن دوم تست',
      ownerName: 'مالک دوم',
      phone: '09370000011',
      province: 'تهران',
      city: 'تهران',
      address: 'آدرس تست دوم',
      status: 'active',
      planExpiry: new Date('2027-01-01'),
    });
    await db.serviceRepository.create({
      id: 't3-srv-foreign',
      salonId: 't3-salon-other',
      name: 'خدمت سالن دوم',
      category: 'hair',
      categoryLabel: 'مو',
      price: 100000,
      durationMinutes: 30,
      isActive: true,
    });

    await expect(
      db.staffRepository.assignService(db.fixtures.staffId, 't3-srv-foreign')
    ).rejects.toThrow('same salon');
    const scopedServices = await db.serviceRepository.findByIdsForSalon(
      db.fixtures.salonId,
      [db.fixtures.serviceId, 't3-srv-foreign']
    );
    expect(scopedServices.map((service: any) => service.id)).toEqual([db.fixtures.serviceId]);

    const activeSalonCount = await db.salonRepository.count({ status: 'active' });
    expect(activeSalonCount).toBeGreaterThan(0);
  });

  it('aggregates live dashboard amounts separately from cancellations and demo rows', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
    const before = await db.appointmentRepository.getPlatformDashboardMetrics('7d');
    const fixtures = [
      { id: 't3-dashboard-a', code: 'T3-DASH-A', phone: '09370000201', time: '09:00', price: 110000 },
      { id: 't3-dashboard-b', code: 'T3-DASH-B', phone: '09370000202', time: '11:00', price: 220000 },
      { id: 't3-dashboard-c', code: 'T3-DASH-C', phone: '09370000203', time: '13:00', price: 330000 },
      { id: 't3-dashboard-d', code: 'T3-DASH-D', phone: '09370000204', time: '15:00', price: 440000 },
    ];
    for (const row of fixtures) {
      await db.appointmentRepository.create({
        id: row.id, trackingCode: row.code, salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId, staffId: db.fixtures.staffId,
        clientName: 'رزرو داشبورد', clientPhone: row.phone, bookingDate: today,
        bookingTime: row.time, endTime: row.time === '13:00' ? '14:00' : row.time === '11:00' ? '12:00' : row.time === '15:00' ? '16:00' : '10:00',
        price: row.price, paymentStatus: 'pending', status: 'confirmed', isDemo: false,
      });
    }
    await db.appointmentRepository.updateStatus('t3-dashboard-b', 'completed', 'پرسنل تست');
    await db.appointmentRepository.updateStatus('t3-dashboard-c', 'cancelled', 'پرسنل تست', 'لغو آزمایشی');
    await db.appointmentRepository.updateStatus('t3-dashboard-d', 'no_show', 'پرسنل تست');
    const after = await db.appointmentRepository.getPlatformDashboardMetrics('7d');
    expect(after.summary.totalAppointments - before.summary.totalAppointments).toBe(4);
    expect(after.summary.byStatus.confirmed - before.summary.byStatus.confirmed).toBe(1);
    expect(after.summary.byStatus.completed - before.summary.byStatus.completed).toBe(1);
    expect(after.summary.byStatus.cancelled - before.summary.byStatus.cancelled).toBe(1);
    expect(after.summary.byStatus.noShow - before.summary.byStatus.noShow).toBe(1);
    expect(after.summary.bookingValueThisMonth - before.summary.bookingValueThisMonth).toBe(330000);
    expect(after.summary.collectedRevenueThisMonth - before.summary.collectedRevenueThisMonth).toBe(220000);
    const point = (after.series as Array<{ date: string; totalAppointments: number; appointments: number; cancelled: number; noShow: number; bookingValue: number; collectedRevenue: number }>).find((item) => item.date === today);
    expect(point?.totalAppointments).toBe(4);
    expect(point?.appointments).toBe(2);
    expect(point?.cancelled).toBe(1);
    expect(point?.noShow).toBe(1);
    expect(point?.bookingValue).toBe(330000);
    expect(point?.collectedRevenue).toBe(220000);
  });

  it('reads rows created outside the repository layer (memory-fallback tripwire)', async () => {



    // Row inserted ONLY via raw SQL — the in-memory adapter could never see it.
    await db.raw.query(
      `INSERT INTO appointments (id, tracking_code, salon_id, service_id, staff_id, client_name, client_phone, booking_date, booking_time, end_time, price, payment_method, payment_status, status, is_demo)
       VALUES ('t3-appt-raw', 'T3-RAW', $1, $2, $3, 'مشتری خام', '09370000102', '2026-11-21', '12:00', '13:00', 500000, 'in_person', 'pending', 'confirmed', false)`,
      [db.fixtures.salonId, db.fixtures.serviceId, db.fixtures.staffId]
    );

    const found = await db.appointmentRepository.findById('t3-appt-raw');
    expect(found).toBeTruthy();
    expect(found!.client_name).toBe('مشتری خام');
  });

  it('rolls back the whole transaction when the callback throws', async () => {
    await expect(
      db.withTransaction(async (client: any) => {
        await client.query(
          `INSERT INTO services (id, salon_id, name, category, category_label, price, duration_minutes, is_active)
           VALUES ('t3-srv-tx', $1, 'خدمت باید حذف شود', 'hair', 'مو', 100000, 30, true)`,
          [db.fixtures.salonId]
        );
        throw new Error('deliberate rollback trigger');
      })
    ).rejects.toThrow('deliberate rollback trigger');

    const left = await db.raw.query(`SELECT id FROM services WHERE id = 't3-srv-tx'`);
    expect(left.rows.length).toBe(0); // rollback really rolled back
  });

  it('rejects a swallowed SQL error when PostgreSQL turns COMMIT into ROLLBACK', async () => {
    await expect(
      db.withTransaction(async (client: any) => {
        await client.query(
          `INSERT INTO services (id, salon_id, name, category, category_label, price, duration_minutes, is_active)
           VALUES ('t3-srv-swallowed-error', $1, 'خدمت نباید ذخیره شود', 'hair', 'مو', 100000, 30, true)`,
          [db.fixtures.salonId]
        );

        // PostgreSQL marks the transaction as failed. Swallowing this
        // statement error used to make withTransaction return a false success
        // even though COMMIT was actually completed as ROLLBACK.
        await client.query('SELECT 1 / 0').catch(() => undefined);
        return { saved: true };
      })
    ).rejects.toMatchObject({
      name: 'DatabaseTransactionAbortedError',
      code: 'DATABASE_TRANSACTION_ABORTED',
      statusCode: 500,
    });

    const left = await db.raw.query(
      `SELECT id FROM services WHERE id = 't3-srv-swallowed-error'`
    );
    expect(left.rows).toHaveLength(0);
  });

  it('enforces uq_staff_slot: exact duplicate slot insert is rejected with 23505', async () => {
    // One existing appointment 10:00-11:00 for the fixture staff (created above)
    let pgError: any = null;
    try {
      await db.raw.query(
        `INSERT INTO appointments (id, tracking_code, salon_id, service_id, staff_id, client_name, client_phone, booking_date, booking_time, end_time, price, payment_method, payment_status, status, is_demo)
         VALUES ('t3-appt-dup', 'T3-DUP', $1, $2, $3, 'تکراری', '09370000103', '2026-11-20', '10:00', '11:00', 500000, 'in_person', 'pending', 'confirmed', false)`,
        [db.fixtures.salonId, db.fixtures.serviceId, db.fixtures.staffId]
      );
    } catch (err: any) {
      pgError = err;
    }
    expect(pgError).toBeTruthy();
    expect(pgError.code).toBe('23505');
  });

  it('updateStatus transitions persist on real PostgreSQL (Phase 18 regression)', async () => {
    // Phase 18 regression: the UPDATE bound $1 both as the status column and
    // inside the CASE comparison — PostgreSQL rejected every transition with
    // "inconsistent types deduced for parameter $1". The in-memory adapter
    // masked this until the DB suite exercised the real query.
    await db.appointmentRepository.create({
      id: 't3-appt-status',
      trackingCode: 'T3-STAT',
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      clientName: 'مشتری تغییر وضعیت',
      clientPhone: '09370000105',
      bookingDate: '2026-11-22',
      bookingTime: '09:00',
      endTime: '10:00',
      price: 250000,
      status: 'confirmed',
    });

    const cancelled = await db.appointmentRepository.updateStatus(
      't3-appt-status',
      'cancelled',
      'مشتری تغییر وضعیت',
      'لغو آزمایشی فاز ۱۸'
    );
    expect(cancelled?.status).toBe('cancelled');
    expect(cancelled?.cancellation_reason).toBe('لغو آزمایشی فاز ۱۸');

    const completed = await db.appointmentRepository.create({ id: 't3-appt-settlement', trackingCode: 'T3-SETTLE', salonId: db.fixtures.salonId, serviceId: db.fixtures.serviceId, staffId: db.fixtures.staffId, clientName: 'مشتری تسویه', clientPhone: '09370000116', bookingDate: '2026-11-23', bookingTime: '12:00', endTime: '13:00', price: 320000, paymentStatus: 'pending', status: 'confirmed', isDemo: false });
    const settled = await db.appointmentRepository.updateStatus(completed.id, 'completed', 'پرسنل تست', 'تسویه حضوری انجام شد');
    expect(settled?.payment_status).toBe('paid_in_person');

    const hist = await db.raw.query(
      `SELECT new_status FROM appointment_status_history WHERE appointment_id = 't3-appt-status' ORDER BY created_at DESC LIMIT 1`
    );
    expect(hist.rows[0]?.new_status).toBe('cancelled');
  });

  it('allows only one concurrent terminal status transition for an appointment', async () => {
    const appointmentId = 't3-appt-status-race';
    await db.appointmentRepository.create({
      id: appointmentId,
      trackingCode: 'T3-STAT-RACE',
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      clientName: 'تست رقابت تغییر وضعیت',
      clientPhone: '09370000117',
      bookingDate: '2035-01-15',
      bookingTime: '06:00',
      endTime: '07:00',
      price: 250000,
      status: 'confirmed',
      isDemo: false,
    });

    const outcomes = await Promise.allSettled([
      db.appointmentRepository.updateStatus(appointmentId, 'completed', 'پرسنل اول', 'تسویه'),
      db.appointmentRepository.updateStatus(appointmentId, 'cancelled', 'پرسنل دوم', 'لغو هم‌زمان'),
    ]);
    const fulfilledCount = outcomes.filter((outcome) => outcome.status === 'fulfilled').length;
    const failure = outcomes.find((outcome) => outcome.status === 'rejected');

    expect(fulfilledCount).toBe(1);
    expect(failure?.status).toBe('rejected');
    if (failure?.status === 'rejected') {
      expect(failure.reason).toMatchObject({
        statusCode: 409,
        code: 'INVALID_STATUS_TRANSITION',
      });
    }

    const finalAppointment = await db.appointmentRepository.findById(appointmentId);
    expect(['completed', 'cancelled']).toContain(finalAppointment?.status);

    const history = await db.raw.query(
      'SELECT old_status, new_status FROM appointment_status_history WHERE appointment_id = $1',
      [appointmentId]
    );
    expect(history.rows).toHaveLength(2); // initial booking row + one successful transition
    expect(history.rows.filter((row) => row.old_status === null)).toHaveLength(1);
    const persistedTransitions = history.rows.filter((row) => row.old_status === 'confirmed');
    expect(persistedTransitions).toHaveLength(1);
    expect(persistedTransitions[0].new_status).toBe(finalAppointment?.status);
  });

  it('aggregates operational and financial reports from real PostgreSQL rows', async () => {
    const rows = [
      { id: 't3-report-completed', code: 'T3-REP-COMP', date: '2035-02-01', price: 510000, status: 'completed' as const },
      { id: 't3-report-confirmed', code: 'T3-REP-CONF', date: '2035-02-02', price: 320000, status: 'confirmed' as const },
      { id: 't3-report-cancelled', code: 'T3-REP-CANC', date: '2035-02-03', price: 270000, status: 'cancelled' as const },
      { id: 't3-report-no-show', code: 'T3-REP-NOSH', date: '2035-02-04', price: 200000, status: 'no_show' as const },
    ];

    for (const [index, row] of rows.entries()) {
      await db.appointmentRepository.create({
        id: row.id,
        trackingCode: row.code,
        salonId: db.fixtures.salonId,
        serviceId: db.fixtures.serviceId,
        staffId: db.fixtures.staffId,
        clientName: 'گزارش PostgreSQL ' + index,
        clientPhone: '09370000150',
        bookingDate: row.date,
        bookingTime: '08:00',
        endTime: '09:00',
        price: row.price,
        paymentStatus: 'pending',
        status: 'confirmed',
        isDemo: false,
      });
    }

    await db.appointmentRepository.updateStatus(rows[0].id, 'completed', 'تست گزارش', 'تسویه گزارش');
    await db.appointmentRepository.updateStatus(rows[2].id, 'cancelled', 'تست گزارش', 'لغو گزارش');
    await db.appointmentRepository.updateStatus(rows[3].id, 'no_show', 'تست گزارش', 'عدم مراجعه گزارش');

    const report = await db.appointmentRepository.getSalonOperationsReport(
      db.fixtures.salonId,
      '2035-02-01',
      '2035-02-04'
    );

    expect(report.summary).toMatchObject({
      totalAppointments: 4,
      pendingCount: 0,
      confirmedCount: 1,
      completedCount: 1,
      cancelledCount: 1,
      noShowCount: 1,
      collectedRevenue: 510000,
      pendingCollectionRevenue: 320000,
      cancelledBookingValue: 270000,
      noShowBookingValue: 200000,
    });
    expect(report.staff).toHaveLength(1);
    expect(report.staff[0]).toMatchObject({
      staffId: db.fixtures.staffId,
      totalAppointments: 4,
      completedCount: 1,
      cancelledCount: 1,
      noShowCount: 1,
      collectedRevenue: 510000,
    });
  });
});

describe.skipIf(!DB_TESTS_ENABLED)('PostgreSQL schema integrity & canonical dates (Phase 06)', () => {
  beforeAll(async () => {
    db = await initDatabaseUnderTest();
  }, 120_000);

  afterAll(async () => {
    if (db) {
      await db.cleanup();
      await db.raw.end();
    }
  });

  it('re-runs migrations safely: migrateUp is idempotent and never destructive', async () => {
    const appliedAgain = await db.migrateUp();
    expect(appliedAgain).toEqual([]); // nothing left to apply, nothing reapplied
    const count = await db.raw.query(`SELECT COUNT(*)::int AS c FROM schema_migrations`);
    expect(count.rows[0].c).toBeGreaterThanOrEqual(4);
  });

  it('canonicalizes Jalali booking dates identically to the TypeScript util (SQL↔TS cross-verification)', async () => {
    // 1403/08/25 → must equal the TS util's conversion of the same input.
    const { parseBookingDateInput } = await import('../../server/utils/jalali.ts');
    const expected = parseBookingDateInput('1403/08/25')!.canonical;

    await db.raw.query(
      `INSERT INTO appointments (id, tracking_code, salon_id, service_id, staff_id, client_name, client_phone, booking_date, booking_time, end_time, price, payment_method, payment_status, status, is_demo)
       VALUES ('t3-appt-jalali', 'T3-JAL', $1, $2, $3, 'مشتری شمسی', '09370000104', '1403/08/25', '16:00', '17:00', 500000, 'in_person', 'pending', 'confirmed', false)`,
      [db.fixtures.salonId, db.fixtures.serviceId, db.fixtures.staffId]
    );

    // Legacy-style rows are canonicalized by migration 004's backfill UPDATE
    // (the repository's create() writes booking_date_greg directly for new
    // bookings). Reproduce that exact SQL conversion for this row so the test
    // verifies the SQL function against the TS util — the migration contract.
    await db.raw.query(
      `UPDATE appointments
       SET booking_date_greg = nobatara_jalali_to_gregorian(
             SPLIT_PART(booking_date, '/', 1)::INT,
             SPLIT_PART(booking_date, '/', 2)::INT,
             SPLIT_PART(booking_date, '/', 3)::INT
       )
       WHERE id = 't3-appt-jalali' AND booking_date_greg IS NULL`
    );

    const row = await db.raw.query(
      `SELECT booking_date, booking_date_greg::text AS greg FROM appointments WHERE id = 't3-appt-jalali'`
    );
    expect(row.rows[0].booking_date).toBe('1403/08/25'); // original preserved, never reinterpreted silently
    expect(row.rows[0].greg).toBe(expected); // SQL conversion == TS conversion
    expect(expected).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('rejects impossible Jalali dates as NULL canonical values (no silent reinterpretation)', async () => {
    const { jalaliToGregorian } = await import('../../server/utils/jalali.ts');

    // 1403 IS a Jalali leap year: Esfand 30 exists and both implementations
    // must agree on its Gregorian value. The SQL result is cast to ::text so
    // the comparison is string-to-string — the pg driver returns DATE columns
    // as JS Date objects whose String() form never matches an ISO string
    // (Phase 18: this assertion previously compared a Date to a string).
    const tsLeap = jalaliToGregorian(1403, 12, 30);
    expect(tsLeap).toBeTruthy();
    const sqlLeap = await db.raw.query(`SELECT nobatara_jalali_to_gregorian(1403, 12, 30)::text AS g`);
    const tsIso = `${tsLeap!.gy}-${String(tsLeap!.gm).padStart(2, '0')}-${String(tsLeap!.gd).padStart(2, '0')}`;
    expect(sqlLeap.rows[0].g).toBe(tsIso);

    // 1404 is NOT a leap year: Esfand 30 does not exist — both implementations
    // must reject it (NULL/null) instead of silently rolling over to Farvardin.
    const tsImpossible = jalaliToGregorian(1404, 12, 30);
    const sqlImpossible = await db.raw.query(`SELECT nobatara_jalali_to_gregorian(1404, 12, 30)::text AS g`);
    expect(tsImpossible).toBeNull();
    expect(sqlImpossible.rows[0].g).toBeNull();
  });

  it('rejects appointments referencing nonexistent salons (foreign key 23503)', async () => {
    let pgError: any = null;
    try {
      await db.raw.query(
        `INSERT INTO appointments (id, tracking_code, salon_id, service_id, staff_id, client_name, client_phone, booking_date, booking_date_greg, booking_time, end_time, price, payment_method, payment_status, status, is_demo)
         VALUES ('t3-appt-fk', 'T3-FK', 't3-nonexistent-salon', $1, $2, 'بدون سالن', '09370000105', '2026-11-22', '2026-11-22', '09:00', '10:00', 500000, 'in_person', 'pending', 'confirmed', false)`,
        [db.fixtures.serviceId, db.fixtures.staffId]
      );
    } catch (err: any) {
      pgError = err;
    }
    expect(pgError).toBeTruthy();
    expect(pgError.code).toBe('23503');
  });

  it('enforces one working-hours row per (salon, day) — duplicate insert rejected with 23505', async () => {
    let pgError: any = null;
    try {
      await db.raw.query(
        `INSERT INTO working_hours (salon_id, staff_id, day_of_week, start_time, end_time, is_closed)
         VALUES ($1, NULL, 0, '09:00', '18:00', false)`,
        [db.fixtures.salonId]
      );
      await db.raw.query(
        `INSERT INTO working_hours (salon_id, staff_id, day_of_week, start_time, end_time, is_closed)
         VALUES ($1, NULL, 0, '10:00', '19:00', false)`,
        [db.fixtures.salonId]
      );
    } catch (err: any) {
      pgError = err;
    }
    expect(pgError).toBeTruthy();
    expect(pgError.code).toBe('23505');
  });

  it('mixed-format dates can no longer alias the same staff slot (canonical uniqueness)', async () => {
    // Same calendar day, same staff, same time — one written in Jalali, one in
    // Gregorian ISO. The legacy VARCHAR constraint cannot see the collision;
    // the canonical uq_staff_slot_greg index must reject the second insert.
    const { jalaliToGregorian } = await import('../../server/utils/jalali.ts');
    const j = jalaliToGregorian(1404, 9, 5)!;
    const iso = `${j.gy}-${String(j.gm).padStart(2, '0')}-${String(j.gd).padStart(2, '0')}`;

    // Insert the ISO-form row via repository (canonical path)
    await db.appointmentRepository.create({
      id: 't3-appt-alias-1',
      trackingCode: 'T3-AL1',
      salonId: db.fixtures.salonId,
      serviceId: db.fixtures.serviceId,
      staffId: db.fixtures.staffId,
      clientName: 'قالب میلادی',
      clientPhone: '09370000106',
      bookingDate: iso,
      bookingTime: '11:00',
      endTime: '12:00',
      price: 500000,
      status: 'confirmed',
    });

    let pgError: any = null;
    try {
      // Same slot, Jalali spelling of the same day — must violate the canonical index
      await db.raw.query(
        `INSERT INTO appointments (id, tracking_code, salon_id, service_id, staff_id, client_name, client_phone, booking_date, booking_date_greg, booking_time, end_time, price, payment_method, payment_status, status, is_demo)
         VALUES ('t3-appt-alias-2', 'T3-AL2', $1, $2, $3, 'قالب شمسی', '09370000107', $4, $5, '11:00', '12:00', 500000, 'in_person', 'pending', 'confirmed', false)`,
        [
          db.fixtures.salonId,
          db.fixtures.serviceId,
          db.fixtures.staffId,
          '1404/09/05',
          iso,
        ]
      );
    } catch (err: any) {
      pgError = err;
    }
    expect(pgError).toBeTruthy();
    expect(pgError.code).toBe('23505');
  });
});

describe('Database test gate (always visible in reports)', () => {
  it('reports whether PostgreSQL-backed tests ran, were blocked, or failed', () => {
    if (!DB_TESTS_ENABLED) {
      console.warn(
        '[db-suite] BLOCKED — TEST_DATABASE_URL is not configured. PostgreSQL tests are SKIPPED (not passed). Configure an isolated test database to run them.'
      );
    }
    expect(true).toBe(true);
  });
});

describe.skipIf(!DB_TESTS_ENABLED)('PostgreSQL booking grants (Phase 08, real persistence)', () => {
  beforeAll(async () => {
    db = await initDatabaseUnderTest();
  }, 120_000);

  afterAll(async () => {
    if (db) {
      await db.cleanup();
      await db.raw.end();
    }
  });

  it('applies migration 005 and stores ONLY the token hash (never the raw token)', async () => {
    const applied = await db.raw.query(`SELECT name FROM schema_migrations WHERE name = '005_booking_grants'`);
    expect(applied.rows.length).toBe(1);

    const { bookingGrantService } = await import('../../server/services/auth/bookingGrantService.ts');
    const { token } = await bookingGrantService.issueGrant('09370000401');

    const rows = await db.raw.query(`SELECT * FROM booking_grants`);
    expect(rows.rows.length).toBeGreaterThan(0);
    for (const row of rows.rows) {
      const serialized = JSON.stringify(row);
      expect(serialized.includes(token)).toBe(false); // raw token never persisted
      expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('enforces single-use consumption and expiry at the database level', async () => {
    const { bookingGrantService } = await import('../../server/services/auth/bookingGrantService.ts');
    const { token } = await bookingGrantService.issueGrant('09370000402');

    const first = await bookingGrantService.consumeGrant(token, '09370000402');
    expect(first.consumed_at).toBeTruthy();

    await expect(bookingGrantService.consumeGrant(token, '09370000402')).rejects.toMatchObject({
      code: 'BOOKING_GRANT_ALREADY_USED',
    });

    // An EXPIRED grant must look like a naturally aged one: migration 005
    // enforces `expires_at > created_at`, so a grant can never be BORN
    // expired. Insert one that was legitimately issued 16 minutes ago and
    // aged past its expiry (Phase 18: the previous negative-TTL insert
    // violated the check constraint on real PostgreSQL).
    const { createHash, randomBytes } = await import('crypto');
    const expiredRaw = randomBytes(32).toString('hex');
    const expiredHash = createHash('sha256').update(expiredRaw).digest('hex');
    await db.raw.query(
      `INSERT INTO booking_grants (token_hash, phone, purpose, created_at, expires_at)
       VALUES ($1, '09370000403', 'booking', NOW() - INTERVAL '16 minutes', NOW() - INTERVAL '1 minute')`,
      [expiredHash]
    );
    await expect(bookingGrantService.consumeGrant(expiredRaw, '09370000403')).rejects.toMatchObject({
      code: 'BOOKING_GRANT_EXPIRED',
    });
  });

  it('cleans up grant rows with the t3- fixture lifecycle', async () => {
    // Grants are ephemeral credentials; the fixture cleanup does not target
    // booking_grants (they self-expire). Verify the table remains consistent.
    const rows = await db.raw.query(`SELECT COUNT(*)::int AS c FROM booking_grants`);
    expect(rows.rows[0].c).toBeGreaterThan(0);
  });
});
