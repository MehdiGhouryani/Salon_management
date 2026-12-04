import type { PoolClient } from 'pg';
import { query, isDatabaseConfigured, withTransaction } from '../db/pool.ts';
import { addMinutesToTime, doIntervalsOverlap } from '../utils/bookingTime.ts';
import { parseBookingDateInput } from '../utils/jalali.ts';

export type AppointmentStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
export type PaymentStatus = 'pending' | 'paid_in_person' | 'refunded' | 'waived';

export interface DbAppointment {
  id: string;
  tracking_code: string;
  salon_id: string;
  service_id: string;
  staff_id: string;
  client_id: string | null;
  client_name: string;
  client_phone: string;
  booking_date: string;
  /** Canonical Gregorian DATE (YYYY-MM-DD when materialized by pg). Phase 06. */
  booking_date_greg?: string | null;
  /** Raw pre-migration date string preserved by migration 004. */
  booking_date_legacy?: string | null;
  booking_time: string;
  end_time: string | null;
  price: string | number;
  payment_method: string;
  payment_status: PaymentStatus;
  status: AppointmentStatus;
  cancellation_reason: string | null;
  notes: string | null;
  is_demo: boolean;
  created_at: Date;
  updated_at: Date;
}

/**
 * Allowed appointment status transitions (Phase 09 — documented business rule:
 * completed / cancelled / no_show are terminal states; no commercial
 * cancellation-window policy is invented here).
 */
export const APPOINTMENT_STATUS_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  pending: ['confirmed', 'cancelled', 'no_show'],
  confirmed: ['completed', 'cancelled', 'no_show'],
  completed: [],
  cancelled: [],
  no_show: [],
};

function createInvalidStatusTransitionError(
  currentStatus: AppointmentStatus,
  newStatus: AppointmentStatus
): Error & { statusCode: number; code: string } {
  const error = new Error(
    'تغییر وضعیت از «' + currentStatus + '» به «' + newStatus + '» مجاز نیست.'
  ) as Error & { statusCode?: number; code?: string };
  error.statusCode = 409;
  error.code = 'INVALID_STATUS_TRANSITION';
  return error as Error & { statusCode: number; code: string };
}

function createRescheduleNotAllowedError(status: AppointmentStatus): Error & { statusCode: number; code: string } {
  const error = new Error(
    'امکان جابجایی نوبت با وضعیت «' + status + '» وجود ندارد.'
  ) as Error & { statusCode?: number; code?: string };
  error.statusCode = 409;
  error.code = 'RESCHEDULE_NOT_ALLOWED';
  return error as Error & { statusCode: number; code: string };
}

export interface CreateAppointmentDto {
  id: string;
  trackingCode: string;
  salonId: string;
  serviceId: string;
  staffId: string;
  clientId?: string | null;
  clientName: string;
  clientPhone: string;
  bookingDate: string;
  bookingTime: string;
  endTime?: string | null;
  price: number;
  paymentMethod?: string;
  paymentStatus?: PaymentStatus;
  status?: AppointmentStatus;
  notes?: string | null;
  isDemo?: boolean;
}

export interface FindAppointmentsFilter {
  date?: string;
  startDate?: string;
  endDate?: string;
  status?: AppointmentStatus;
  staffId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export type PlatformDashboardRange = '7d' | '30d' | '12m';

export interface SalonOperationsReportMetrics {
  pendingCount: number;
  confirmedCount: number;
  completedCount: number;
  cancelledCount: number;
  noShowCount: number;
  collectedRevenue: number;
  pendingCollectionRevenue: number;
  cancelledBookingValue: number;
  noShowBookingValue: number;
}

export interface SalonOperationsReport {
  summary: SalonOperationsReportMetrics & { totalAppointments: number };
  staff: Array<SalonOperationsReportMetrics & { staffId: string; totalAppointments: number }>;
}

export interface PlatformDashboardMetrics {
  range: PlatformDashboardRange;
  startDate: string;
  endDate: string;
  granularity: 'day' | 'month';
  summary: {
    totalAppointments: number;
    byStatus: { pending: number; confirmed: number; completed: number; cancelled: number; noShow: number };
    bookingValueThisMonth: number;
    collectedRevenueThisMonth: number;
  };
  series: Array<{ date: string; totalAppointments: number; appointments: number; cancelled: number; noShow: number; bookingValue: number; collectedRevenue: number }>;
}

// In-memory fallback map exclusively for development/test when database is not configured

/** Escape LIKE metacharacters so appointment search treats user input literally. */
function appointmentSearchPattern(search: string): string {
  const escaped = search.trim().replace(/[!%_]/g, (character) => `!${character}`);
  return `%${escaped}%`;
}

const inMemoryAppointments: Map<string, DbAppointment> = new Map([
  [
    'apt-101',
    {
      id: 'apt-101',
      tracking_code: 'GIS-8921',
      salon_id: 'sal-101',
      service_id: 'srv-101',
      staff_id: 'stf-101',
      client_id: 'cli-101',
      client_name: 'رویا حسینی',
      client_phone: '09123456789',
      booking_date: '1403/08/20',
      booking_time: '10:30',
      end_time: '13:30',
      price: 2400000,
      payment_method: 'in_person',
      payment_status: 'pending',
      status: 'confirmed',
      cancellation_reason: null,
      notes: 'لطفا رنگساژ دودی نسکافه‌ای مد نظر قرار گیرد',
      is_demo: true,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ],
  [
    'apt-102',
    {
      id: 'apt-102',
      tracking_code: 'GIS-8922',
      salon_id: 'sal-101',
      service_id: 'srv-103',
      staff_id: 'stf-102',
      client_id: 'cli-102',
      client_name: 'الهام سمیعی',
      client_phone: '09351234567',
      booking_date: '1403/08/21',
      booking_time: '14:00',
      end_time: '15:30',
      price: 680000,
      payment_method: 'in_person',
      payment_status: 'pending',
      status: 'confirmed',
      cancellation_reason: null,
      notes: null,
      is_demo: true,
      created_at: new Date(),
      updated_at: new Date(),
    },
  ],
]);

export const appointmentRepository = {
  async findById(id: string, client?: PoolClient): Promise<DbAppointment | null> {
    if (!isDatabaseConfigured()) {
      return inMemoryAppointments.get(id) || null;
    }

    const res = await query<DbAppointment>(
      `SELECT * FROM appointments WHERE id = $1 LIMIT 1`,
      [id],
      client
    );
    return res.rows[0] || null;
  },

  async findByIdForUpdate(id: string, client?: PoolClient): Promise<DbAppointment | null> {
    if (!isDatabaseConfigured()) {
      return inMemoryAppointments.get(id) || null;
    }
    if (!client) {
      throw new Error('findByIdForUpdate requires an active transaction client.');
    }

    const res = await query<DbAppointment>(
      'SELECT * FROM appointments WHERE id = $1 FOR UPDATE',
      [id],
      client
    );
    return res.rows[0] || null;
  },

  async findByTrackingCode(trackingCode: string, client?: PoolClient): Promise<DbAppointment | null> {
    if (!isDatabaseConfigured()) {
      for (const appt of inMemoryAppointments.values()) {
        if (appt.tracking_code === trackingCode) return appt;
      }
      return null;
    }

    const res = await query<DbAppointment>(
      `SELECT * FROM appointments WHERE tracking_code = $1 LIMIT 1`,
      [trackingCode],
      client
    );
    return res.rows[0] || null;
  },

  async findBySalonId(
    salonId: string,
    filter: FindAppointmentsFilter = {},
    client?: PoolClient
  ): Promise<DbAppointment[]> {
    if (!isDatabaseConfigured()) {
      let list = Array.from(inMemoryAppointments.values()).filter((a) => a.salon_id === salonId);
      if (filter.status) list = list.filter((a) => a.status === filter.status);
      if (filter.staffId) list = list.filter((a) => a.staff_id === filter.staffId);
      if (filter.date) list = list.filter((a) => a.booking_date === filter.date);
      if (filter.startDate) list = list.filter((a) => a.booking_date >= filter.startDate!);
      if (filter.endDate) list = list.filter((a) => a.booking_date <= filter.endDate!);
      const search = filter.search?.trim().toLocaleLowerCase();
      if (search) {
        list = list.filter((appointment) =>
          appointment.client_name.toLocaleLowerCase().includes(search) ||
          appointment.client_phone.includes(search) ||
          appointment.tracking_code.toLocaleLowerCase().includes(search)
        );
      }
      const offset = filter.offset && filter.offset > 0 ? filter.offset : 0;
      const limit = filter.limit && filter.limit > 0 ? filter.limit : list.length;
      return list.slice(offset, offset + limit);
    }

    const conditions: string[] = ['salon_id = $1'];
    const values: any[] = [salonId];
    let idx = 2;

    if (filter.status) {
      conditions.push(`status = $${idx++}`);
      values.push(filter.status);
    }
    if (filter.staffId) {
      conditions.push(`staff_id = $${idx++}`);
      values.push(filter.staffId);
    }
    // Date filters run against the canonical DATE column (Phase 06); legacy
    // mixed-format strings are covered through the migrated canonical values.
    if (filter.date) {
      conditions.push(`booking_date_greg = $${idx++}::date`);
      values.push(filter.date);
    }
    if (filter.startDate) {
      conditions.push(`booking_date_greg >= $${idx++}::date`);
      values.push(filter.startDate);
    }
    if (filter.endDate) {
      conditions.push(`booking_date_greg <= $${idx++}::date`);
      values.push(filter.endDate);
    }
    const search = filter.search?.trim();
    if (search) {
      conditions.push(`(
        client_name ILIKE $${idx} ESCAPE '!'
        OR client_phone ILIKE $${idx} ESCAPE '!'
        OR tracking_code ILIKE $${idx} ESCAPE '!'
      )`);
      values.push(appointmentSearchPattern(search));
      idx++;
    }

    const limit = filter.limit && filter.limit > 0 ? filter.limit : 100;
    const offset = filter.offset && filter.offset >= 0 ? filter.offset : 0;

    values.push(limit);
    const limitIdx = idx++;
    values.push(offset);
    const offsetIdx = idx++;

    const res = await query<DbAppointment>(
      `SELECT * FROM appointments
       WHERE ${conditions.join(' AND ')}
       ORDER BY booking_date DESC, booking_time ASC
       LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      values,
      client
    );
    return res.rows;
  },

  /**
   * Fetches only the rows required by the salon dashboard:
   * every appointment on the target day plus the next 10 pending/confirmed
   * appointments from the current Tehran time onward. This avoids loading an
   * arbitrary first page of the salon's full appointment history.
   */
  async findDashboardAppointments(
    salonId: string,
    targetDate: string,
    currentTime: string,
    client?: PoolClient
  ): Promise<{ todayAppointments: DbAppointment[]; upcomingAppointments: DbAppointment[] }> {
    if (!isDatabaseConfigured()) {
      const salonAppointments = Array.from(inMemoryAppointments.values()).filter(
        (appointment) => appointment.salon_id === salonId
      );
      const dateOf = (appointment: DbAppointment) =>
        appointment.booking_date_greg || appointment.booking_date;
      const todayAppointments = salonAppointments.filter(
        (appointment) => dateOf(appointment) === targetDate
      );
      const upcomingAppointments = salonAppointments
        .filter((appointment) =>
          ['pending', 'confirmed'].includes(appointment.status) &&
          (dateOf(appointment) > targetDate ||
            (dateOf(appointment) === targetDate && appointment.booking_time >= currentTime))
        )
        .sort((a, b) =>
          `${dateOf(a)} ${a.booking_time}`.localeCompare(`${dateOf(b)} ${b.booking_time}`)
        )
        .slice(0, 10);

      return { todayAppointments, upcomingAppointments };
    }

    // A single round-trip returns the full target-day set and a bounded
    // upcoming set. The canonical DATE predicates preserve use of the
    // salon/date indexes; the NULL fallback covers legacy ISO text dates.
    const result = await query<DbAppointment & { dashboard_group: number }>(
      `WITH today_rows AS (
         SELECT a.*
         FROM appointments a
         WHERE a.salon_id = $1
           AND (
             a.booking_date_greg = $2::date
             OR (a.booking_date_greg IS NULL AND a.booking_date = $2::date::text::date::text)
           )
       ),
       upcoming_rows AS (
         SELECT a.*
         FROM appointments a
         WHERE a.salon_id = $1
           AND a.status IN ('pending', 'confirmed')
           AND (
             a.booking_date_greg > $2::date
             OR (a.booking_date_greg = $2::date AND a.booking_time::time >= $3::time)
             OR (a.booking_date_greg IS NULL AND a.booking_date > $2::date::text)
             OR (
               a.booking_date_greg IS NULL
               AND a.booking_date = $2::date::text
               AND a.booking_time::time >= $3::time
             )
           )
         ORDER BY COALESCE(a.booking_date_greg::text, a.booking_date) ASC, a.booking_time ASC
         LIMIT 10
       ),
       dashboard_rows AS (
         SELECT today_rows.*, 0::int AS dashboard_group FROM today_rows
         UNION ALL
         SELECT upcoming_rows.*, 1::int AS dashboard_group FROM upcoming_rows
       )
       SELECT *
       FROM dashboard_rows
       ORDER BY dashboard_group ASC,
                COALESCE(booking_date_greg::text, booking_date) ASC,
                booking_time ASC`,
      [salonId, targetDate, currentTime],
      client
    );

    const todayAppointments: DbAppointment[] = [];
    const upcomingAppointments: DbAppointment[] = [];
    for (const row of result.rows) {
      const { dashboard_group: group, ...appointment } = row;
      if (group === 0) todayAppointments.push(appointment);
      else upcomingAppointments.push(appointment);
    }

    return { todayAppointments, upcomingAppointments };
  },

  /**
   * Checks an exact active duplicate without loading the customer's booking history.
   * bookingDate is canonicalized at the repository boundary for database consistency.
   */
  async hasDuplicateClientBooking(
    phone: string,
    salonId: string,
    serviceId: string,
    bookingDate: string,
    bookingTime: string,
    client?: PoolClient
  ): Promise<boolean> {
    const parsedDate = parseBookingDateInput(bookingDate);
    if (!parsedDate) {
      throw new Error(`Invalid booking date for duplicate lookup: "${bookingDate}".`);
    }
    const canonicalDate = parsedDate.canonical;

    if (!isDatabaseConfigured()) {
      return Array.from(inMemoryAppointments.values()).some((appointment) =>
        appointment.client_phone === phone &&
        appointment.salon_id === salonId &&
        appointment.service_id === serviceId &&
        appointment.booking_date === canonicalDate &&
        appointment.booking_time === bookingTime &&
        appointment.status !== 'cancelled'
      );
    }

    const result = await query<{ found: number }>(
      `SELECT 1 AS found
       FROM appointments
       WHERE client_phone = $1
         AND salon_id = $2
         AND service_id = $3
         AND booking_date_greg = $4::date
         AND booking_time = $5
         AND status <> 'cancelled'
       LIMIT 1`,
      [phone, salonId, serviceId, canonicalDate, bookingTime],
      client
    );
    return result.rows.length > 0;
  },

  async findByClientPhone(phone: string, client?: PoolClient): Promise<DbAppointment[]> {
    if (!isDatabaseConfigured()) {
      return Array.from(inMemoryAppointments.values())
        .filter((a) => a.client_phone === phone)
        .sort((a, b) => b.booking_date.localeCompare(a.booking_date) || b.booking_time.localeCompare(a.booking_time));
    }

    const res = await query<DbAppointment>(
      `SELECT * FROM appointments WHERE client_phone = $1 ORDER BY booking_date DESC, booking_time DESC`,
      [phone],
      client
    );
    return res.rows;
  },

  /**
   * Simple point check: returns true if exact start time is not taken
   */
  async checkSlotAvailability(
    salonId: string,
    staffId: string,
    bookingDate: string,
    bookingTime: string,
    excludeAppointmentId?: string,
    client?: PoolClient
  ): Promise<boolean> {
    if (!isDatabaseConfigured()) {
      for (const appt of inMemoryAppointments.values()) {
        if (
          appt.salon_id === salonId &&
          appt.staff_id === staffId &&
          appt.booking_date === bookingDate &&
          appt.booking_time === bookingTime &&
          appt.status !== 'cancelled' &&
          appt.id !== excludeAppointmentId
        ) {
          return false;
        }
      }
      return true;
    }

    const conditions = [
      'salon_id = $1',
      'staff_id = $2',
      'booking_date = $3',
      'booking_time = $4',
      "status NOT IN ('cancelled')",
    ];
    const values: any[] = [salonId, staffId, bookingDate, bookingTime];

    if (excludeAppointmentId) {
      conditions.push('id != $5');
      values.push(excludeAppointmentId);
    }

    const res = await query<{ count: string }>(
      `SELECT COUNT(*) as count FROM appointments WHERE ${conditions.join(' AND ')}`,
      values,
      client
    );
    return parseInt(res.rows[0]?.count || '0', 10) === 0;
  },

  /**
   * Production-grade interval overlap check:
   * Returns true if slot [bookingTime, endTime) is completely FREE with zero overlap.
   * Returns false if an active appointment already occupies any part of this time window.
   */
  async checkSlotOverlap(
    salonId: string,
    staffId: string,
    bookingDate: string,
    bookingTime: string,
    endTime: string,
    excludeAppointmentId?: string,
    client?: PoolClient
  ): Promise<boolean> {
    // Canonical date resolution at the repository boundary (Phase 06):
    // Gregorian ISO or validated Jalali input; unparseable dates can never be
    // "free" — they are rejected rather than guessed.
    const canonicalDay = parseBookingDateInput(bookingDate);
    if (!canonicalDay) return false;
    const canonicalDate = canonicalDay.canonical;

    if (!isDatabaseConfigured()) {
      for (const appt of inMemoryAppointments.values()) {
        if (
          appt.salon_id === salonId &&
          appt.staff_id === staffId &&
          appt.booking_date === canonicalDate &&
          appt.status !== 'cancelled' &&
          appt.id !== excludeAppointmentId
        ) {
          const existingEnd = appt.end_time || addMinutesToTime(appt.booking_time, 60);
          if (doIntervalsOverlap(bookingTime, endTime, appt.booking_time, existingEnd)) {
            return false; // Overlap detected! Slot is not available
          }
        }
      }
      return true;
    }

    // In SQL:
    // Two intervals [A_start, A_end) and [B_start, B_end) overlap if:
    // A_start < B_end AND B_start < A_end
    // Date comparison uses the canonical DATE column (Phase 06): mixed-format
    // legacy strings can no longer alias the same calendar day into two slots.
    const conditions = [
      'salon_id = $1',
      'staff_id = $2',
      'booking_date_greg = $3::date',
      "status NOT IN ('cancelled')",
      'booking_time::time < $4::time',
      "COALESCE(NULLIF(end_time, '')::time, booking_time::time + INTERVAL '60 minutes') > $5::time",
    ];
    const values: any[] = [salonId, staffId, bookingDate, endTime, bookingTime];

    if (excludeAppointmentId) {
      conditions.push('id != $6');
      values.push(excludeAppointmentId);
    }

    // Row-level lock (R7 defense in depth): conflicting appointment rows are
    // locked FOR UPDATE inside the caller's transaction, so a concurrent
    // transaction checking the same slot blocks until the first commits/rolls back.
    // Comparison uses the canonical DATE column (Phase 06).
    const res = await query<{ id: string }>(
      `SELECT id FROM appointments WHERE ${conditions.join(' AND ')} FOR UPDATE`,
      values,
      client
    );
    return res.rows.length === 0;
  },

  async create(dto: CreateAppointmentDto, client?: PoolClient): Promise<DbAppointment> {
    // Canonical date resolution (Phase 06): bookingDate may arrive as a
    // validated Gregorian ISO or Jalali string; booking_date_greg stores the
    // one canonical calendar date. Unparseable values are rejected — never guessed.
    const canonicalDate = parseBookingDateInput(dto.bookingDate);
    if (!canonicalDate) {
      throw new Error(`Invalid booking date: "${dto.bookingDate}". Expected YYYY-MM-DD or a valid Jalali date.`);
    }
    const bookingDateGreg = canonicalDate.canonical;

    if (!isDatabaseConfigured()) {
      const created: DbAppointment = {
        id: dto.id,
        tracking_code: dto.trackingCode,
        salon_id: dto.salonId,
        service_id: dto.serviceId,
        staff_id: dto.staffId,
        client_id: dto.clientId || null,
        client_name: dto.clientName,
        client_phone: dto.clientPhone,
        // In-memory adapter stores the canonical ISO string so dev behavior
        // mirrors the database's DATE column exactly.
        booking_date: bookingDateGreg,
        booking_date_greg: bookingDateGreg,
        booking_time: dto.bookingTime,
        end_time: dto.endTime || null,
        price: dto.price,
        payment_method: dto.paymentMethod || 'in_person',
        payment_status: dto.paymentStatus || 'pending',
        status: dto.status || 'confirmed',
        cancellation_reason: null,
        notes: dto.notes || null,
        is_demo: dto.isDemo || false,
        created_at: new Date(),
        updated_at: new Date(),
      };
      inMemoryAppointments.set(dto.id, created);
      return created;
    }

    const res = await query<DbAppointment>(
      `INSERT INTO appointments (
        id, tracking_code, salon_id, service_id, staff_id, client_id,
        client_name, client_phone, booking_date, booking_date_greg, booking_time, end_time,
        price, payment_method, payment_status, status, notes, is_demo
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11, $12,
        $13, $14, $15, $16, $17, $18
      )
      RETURNING *`,
      [
        dto.id,
        dto.trackingCode,
        dto.salonId,
        dto.serviceId,
        dto.staffId,
        dto.clientId || null,
        dto.clientName,
        dto.clientPhone,
        dto.bookingDate,
        bookingDateGreg,
        dto.bookingTime,
        dto.endTime || null,
        dto.price,
        dto.paymentMethod || 'in_person',
        dto.paymentStatus || 'pending',
        dto.status || 'confirmed',
        dto.notes || null,
        dto.isDemo || false,
      ],
      client
    );

    // Record initial status history
    await query(
      `INSERT INTO appointment_status_history (
        appointment_id, old_status, new_status, changed_by_name, reason
      ) VALUES ($1, NULL, $2, $3, $4)`,
      [dto.id, dto.status || 'confirmed', dto.clientName, 'نوبت اولیه ثبت شد'],
      client
    );

    return res.rows[0];
  },

  async updateNotes(id: string, notes: string | null, client?: PoolClient): Promise<DbAppointment | null> {
    if (!isDatabaseConfigured()) {
      const existing = inMemoryAppointments.get(id);
      if (!existing) return null;
      existing.notes = notes;
      existing.updated_at = new Date();
      return existing;
    }

    const result = await query<DbAppointment>(
      'UPDATE appointments SET notes = $2, updated_at = NOW() WHERE id = $1 RETURNING *',
      [id, notes],
      client
    );
    return result.rows[0] || null;
  },

  async updateStatus(
    id: string,
    newStatus: AppointmentStatus,
    changedByName: string,
    reason?: string,
    changedByUserId?: string,
    client?: PoolClient
  ): Promise<DbAppointment | null> {
    if (!isDatabaseConfigured()) {
      const existing = inMemoryAppointments.get(id);
      if (!existing) return null;
      // Phase 09: enforce the status transition map (terminal states are final).
      if (!APPOINTMENT_STATUS_TRANSITIONS[existing.status]?.includes(newStatus)) {
        throw createInvalidStatusTransitionError(existing.status, newStatus);
      }
      existing.status = newStatus;
      if (newStatus === 'completed' && existing.payment_status === 'pending') existing.payment_status = 'paid_in_person';
      if (newStatus === 'cancelled') {
        existing.cancellation_reason = reason || null;
      }
      existing.updated_at = new Date();
      return existing;
    }

    const current = await this.findById(id, client);
    if (!current) return null;

    // Phase 09: enforce the status transition map (terminal states are final).
    if (!APPOINTMENT_STATUS_TRANSITIONS[current.status]?.includes(newStatus)) {
      throw createInvalidStatusTransitionError(current.status, newStatus);
    }

    // Transactional mutation (Phase 06): the status change and its history
    // row must commit or roll back together when no outer transaction exists.
    // Phase 18: the status value is bound TWICE ($1 for the column, $4 for the
    // CASE comparison). A single $1 in both positions made PostgreSQL deduce
    // "inconsistent types for parameter $1" (varchar column vs literal
    // comparison) and fail every status transition on real PostgreSQL — the
    // in-memory adapter masked this until the Phase 18 DB suite ran it.
    const runUpdate = async (txClient?: PoolClient): Promise<DbAppointment | null> => {
      const res = await query<DbAppointment>(
        `UPDATE appointments
         SET status = $1,
             payment_status = CASE
               WHEN $4 = 'completed' AND payment_status = 'pending' THEN 'paid_in_person'
               ELSE payment_status
             END,
             cancellation_reason = CASE WHEN $4 = 'cancelled' THEN $2 ELSE cancellation_reason END,
             updated_at = NOW()
         WHERE id = $3 AND status = $5
         RETURNING *`,
        [newStatus, reason || null, id, newStatus, current.status],
        txClient
      );

      const updated = res.rows[0];
      if (!updated) {
        const latest = await this.findById(id, txClient);
        if (!latest) {
          const error = new Error('نوبت مورد نظر یافت نشد.') as Error & {
            statusCode?: number;
            code?: string;
          };
          error.statusCode = 404;
          error.code = 'APPOINTMENT_NOT_FOUND';
          throw error;
        }
        // Another request changed the row after our initial read. The
        // compare-and-set UPDATE prevents overwriting that newer state.
        throw createInvalidStatusTransitionError(latest.status, newStatus);
      }

      // Record status transition in audit history
      await query(
        `INSERT INTO appointment_status_history (
          appointment_id, old_status, new_status, changed_by_user_id, changed_by_name, reason
        ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, current.status, newStatus, changedByUserId || null, changedByName, reason || null],
        txClient
      );

      return res.rows[0] || null;
    };

    if (client) {
      return await runUpdate(client);
    }
    return await withTransaction(async (txClient) => runUpdate(txClient));
  },

  /** Phase 10: total matching appointments for stable pagination. */
  async countBySalonId(
    salonId: string,
    filter: FindAppointmentsFilter = {},
    client?: PoolClient
  ): Promise<number> {
    if (!isDatabaseConfigured()) {
      let list = Array.from(inMemoryAppointments.values()).filter((a) => a.salon_id === salonId);
      if (filter.status) list = list.filter((a) => a.status === filter.status);
      if (filter.staffId) list = list.filter((a) => a.staff_id === filter.staffId);
      if (filter.date) list = list.filter((a) => a.booking_date === filter.date);
      if (filter.startDate) list = list.filter((a) => a.booking_date >= filter.startDate!);
      if (filter.endDate) list = list.filter((a) => a.booking_date <= filter.endDate!);
      const search = filter.search?.trim().toLocaleLowerCase();
      if (search) {
        list = list.filter((appointment) =>
          appointment.client_name.toLocaleLowerCase().includes(search) ||
          appointment.client_phone.includes(search) ||
          appointment.tracking_code.toLocaleLowerCase().includes(search)
        );
      }
      return list.length;
    }

    const conditions: string[] = ['salon_id = $1'];
    const values: any[] = [salonId];
    let idx = 2;
    if (filter.status) {
      conditions.push(`status = $${idx++}`);
      values.push(filter.status);
    }
    if (filter.staffId) {
      conditions.push(`staff_id = $${idx++}`);
      values.push(filter.staffId);
    }
    if (filter.date) {
      conditions.push(`booking_date_greg = $${idx++}::date`);
      values.push(filter.date);
    }
    if (filter.startDate) {
      conditions.push(`booking_date_greg >= $${idx++}::date`);
      values.push(filter.startDate);
    }
    if (filter.endDate) {
      conditions.push(`booking_date_greg <= $${idx++}::date`);
      values.push(filter.endDate);
    }
    const search = filter.search?.trim();
    if (search) {
      conditions.push(`(
        client_name ILIKE $${idx} ESCAPE '!'
        OR client_phone ILIKE $${idx} ESCAPE '!'
        OR tracking_code ILIKE $${idx} ESCAPE '!'
      )`);
      values.push(appointmentSearchPattern(search));
      idx++;
    }

    const res = await query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM appointments WHERE ${conditions.join(' AND ')}`,
      values,
      client
    );
    return res.rows[0]?.total ?? 0;
  },

  async reschedule(
    id: string,
    newDate: string,
    newTime: string,
    newEndTime: string,
    newStaffId?: string,
    changedByName?: string,
    changedByUserId?: string,
    client?: PoolClient,
    notes?: string | null,
    newPrice?: number
  ): Promise<DbAppointment | null> {
    const canonicalNewDate = parseBookingDateInput(newDate);
    if (!canonicalNewDate) {
      throw new Error(`Invalid reschedule date: "${newDate}". Expected YYYY-MM-DD or a valid Jalali date.`);
    }

    if (!isDatabaseConfigured()) {
      const current = inMemoryAppointments.get(id);
      if (!current) return null;
      if (!['pending', 'confirmed'].includes(current.status)) {
        throw createRescheduleNotAllowedError(current.status);
      }

      current.booking_date = canonicalNewDate.canonical;
      current.booking_date_greg = canonicalNewDate.canonical;
      current.booking_time = newTime;
      current.end_time = newEndTime;
      if (newStaffId) current.staff_id = newStaffId;
      if (newPrice !== undefined) current.price = newPrice;
      if (notes !== undefined) current.notes = notes;
      current.updated_at = new Date();
      return current;
    }

    const runReschedule = async (txClient: PoolClient): Promise<DbAppointment | null> => {
      // Read and lock the current row inside this transaction. A status read
      // performed before BEGIN can become stale while another request cancels
      // or completes the appointment.
      const current = await this.findByIdForUpdate(id, txClient);
      if (!current) return null;
      if (!['pending', 'confirmed'].includes(current.status)) {
        throw createRescheduleNotAllowedError(current.status);
      }

      const targetStaffId = newStaffId || current.staff_id;
      const res = await query<DbAppointment>(
        `UPDATE appointments
         SET booking_date = $1,
             booking_date_greg = $6::date,
             booking_time = $2,
             end_time = $3,
             staff_id = $4,
             notes = CASE WHEN $7::boolean THEN $8::text ELSE notes END,
             price = CASE WHEN $9::boolean THEN $10::bigint ELSE price END,
             updated_at = NOW()
         WHERE id = $5 AND status IN ('pending', 'confirmed')
         RETURNING *`,
        [newDate, newTime, newEndTime, targetStaffId, id, canonicalNewDate.canonical, notes !== undefined, notes ?? null, newPrice !== undefined, newPrice ?? null],
        txClient
      );

      const updated = res.rows[0];
      if (!updated) {
        const latest = await this.findById(id, txClient);
        if (!latest) return null;
        throw createRescheduleNotAllowedError(latest.status);
      }

      await query(
        `INSERT INTO appointment_status_history (
          appointment_id, old_status, new_status, changed_by_user_id, changed_by_name, reason
        ) VALUES ($1, $2, $2, $3, $4, $5)`,
        [
          id,
          current.status,
          changedByUserId || null,
          changedByName || 'پرسنل سالن',
          `تغییر زمان نوبت از ${current.booking_date} ${current.booking_time} به ${newDate} ${newTime}`,
        ],
        txClient
      );

      return updated;
    };

    if (client) {
      return await runReschedule(client);
    }
    return await withTransaction(async (txClient) => runReschedule(txClient));
  },

  /**
   * Aggregates date-scoped salon operations and settlement metrics in PostgreSQL.
   * The in-memory adapter mirrors the same definitions for development tests.
   */
  async getSalonOperationsReport(
    salonId: string,
    fromDate: string,
    toDate: string,
    client?: PoolClient
  ): Promise<SalonOperationsReport> {
    if (!isDatabaseConfigured()) {
      const rows = Array.from(inMemoryAppointments.values()).filter((appointment) => {
        const date = appointment.booking_date_greg || appointment.booking_date;
        return appointment.salon_id === salonId && date >= fromDate && date <= toDate;
      });

      const summarize = (items: DbAppointment[]) => ({
        totalAppointments: items.length,
        pendingCount: items.filter((item) => item.status === 'pending').length,
        confirmedCount: items.filter((item) => item.status === 'confirmed').length,
        completedCount: items.filter((item) => item.status === 'completed').length,
        cancelledCount: items.filter((item) => item.status === 'cancelled').length,
        noShowCount: items.filter((item) => item.status === 'no_show').length,
        collectedRevenue: items.reduce((sum, item) => sum + (
          item.status === 'completed' && item.payment_status === 'paid_in_person' ? Number(item.price || 0) : 0
        ), 0),
        pendingCollectionRevenue: items.reduce((sum, item) => sum + (
          item.status === 'confirmed' && item.payment_status === 'pending' ? Number(item.price || 0) : 0
        ), 0),
        cancelledBookingValue: items.reduce((sum, item) => sum + (
          item.status === 'cancelled' ? Number(item.price || 0) : 0
        ), 0),
        noShowBookingValue: items.reduce((sum, item) => sum + (
          item.status === 'no_show' ? Number(item.price || 0) : 0
        ), 0),
      });

      const byStaff = new Map<string, DbAppointment[]>();
      for (const appointment of rows) {
        const staffRows = byStaff.get(appointment.staff_id) || [];
        staffRows.push(appointment);
        byStaff.set(appointment.staff_id, staffRows);
      }
      return {
        summary: summarize(rows),
        staff: Array.from(byStaff.entries()).map(([staffId, items]) => ({ staffId, ...summarize(items) }))
          .sort((a, b) => b.collectedRevenue - a.collectedRevenue || b.totalAppointments - a.totalAppointments),
      };
    }

    const [summaryResult, staffResult] = await Promise.all([
      query<Record<string, string | number>>(
        `SELECT
           COUNT(*)::int AS total_appointments,
           COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count,
           COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed_count,
           COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_count,
           COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_count,
           COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show_count,
           COALESCE(SUM(price) FILTER (WHERE status = 'completed' AND payment_status = 'paid_in_person'), 0)::bigint AS collected_revenue,
           COALESCE(SUM(price) FILTER (WHERE status = 'confirmed' AND payment_status = 'pending'), 0)::bigint AS pending_collection_revenue,
           COALESCE(SUM(price) FILTER (WHERE status = 'cancelled'), 0)::bigint AS cancelled_booking_value,
           COALESCE(SUM(price) FILTER (WHERE status = 'no_show'), 0)::bigint AS no_show_booking_value
         FROM appointments
         WHERE salon_id = $1 AND booking_date_greg BETWEEN $2::date AND $3::date`,
        [salonId, fromDate, toDate],
        client
      ),
      query<Record<string, string | number>>(
        `SELECT
           staff_id,
           COUNT(*)::int AS total_appointments,
           COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count,
           COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed_count,
           COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_count,
           COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_count,
           COUNT(*) FILTER (WHERE status = 'no_show')::int AS no_show_count,
           COALESCE(SUM(price) FILTER (WHERE status = 'completed' AND payment_status = 'paid_in_person'), 0)::bigint AS collected_revenue,
           COALESCE(SUM(price) FILTER (WHERE status = 'confirmed' AND payment_status = 'pending'), 0)::bigint AS pending_collection_revenue,
           COALESCE(SUM(price) FILTER (WHERE status = 'cancelled'), 0)::bigint AS cancelled_booking_value,
           COALESCE(SUM(price) FILTER (WHERE status = 'no_show'), 0)::bigint AS no_show_booking_value
         FROM appointments
         WHERE salon_id = $1 AND booking_date_greg BETWEEN $2::date AND $3::date
         GROUP BY staff_id
         ORDER BY collected_revenue DESC, total_appointments DESC, staff_id ASC`,
        [salonId, fromDate, toDate],
        client
      ),
    ]);

    const mapMetrics = (row: Record<string, string | number>) => ({
      pendingCount: Number(row.pending_count || 0),
      confirmedCount: Number(row.confirmed_count || 0),
      completedCount: Number(row.completed_count || 0),
      cancelledCount: Number(row.cancelled_count || 0),
      noShowCount: Number(row.no_show_count || 0),
      collectedRevenue: Number(row.collected_revenue || 0),
      pendingCollectionRevenue: Number(row.pending_collection_revenue || 0),
      cancelledBookingValue: Number(row.cancelled_booking_value || 0),
      noShowBookingValue: Number(row.no_show_booking_value || 0),
    });
    const summaryRow = summaryResult.rows[0] || {};
    return {
      summary: {
        totalAppointments: Number(summaryRow.total_appointments || 0),
        ...mapMetrics(summaryRow),
      },
      staff: staffResult.rows.map((row) => ({
        staffId: String(row.staff_id),
        totalAppointments: Number(row.total_appointments || 0),
        ...mapMetrics(row),
      })),
    };
  },

  async countAll(client?: PoolClient): Promise<number> {
    if (!isDatabaseConfigured()) {
      return inMemoryAppointments.size;
    }
    const res = await query<{ count: string }>(
      `SELECT COUNT(*) as count FROM appointments`,
      [],
      client
    );
    return parseInt(res.rows[0]?.count || '0', 10);
  },

  /**
   * Per-salon booking aggregates for the Super Admin console (Phase 18).
   *
   * All numbers are computed from real appointment rows — never fabricated:
   *  - monthlyRevenue: collected in-person service revenue (completed rows
   *    with payment_status = paid_in_person) in the CURRENT Asia/Tehran month.
   *  - totalAppointments: all non-demo appointment rows for the salon.
   *
   * Salons with no rows are simply absent from the returned map; callers
   * must treat a missing entry as all-zero.
   */
  async getSalonBookingAggregates(
    salonIds: string[],
    client?: PoolClient
  ): Promise<Map<string, { monthlyRevenue: number; totalAppointments: number }>> {
    const aggregates = new Map<string, { monthlyRevenue: number; totalAppointments: number }>();
    if (salonIds.length === 0) return aggregates;

    if (!isDatabaseConfigured()) {
      const monthStart = tehranMonthStart();
      const monthEnd = tehranMonthEnd(monthStart);
      for (const appt of inMemoryAppointments.values()) {
        if (appt.is_demo || !salonIds.includes(appt.salon_id)) continue;
        const entry = aggregates.get(appt.salon_id) || { monthlyRevenue: 0, totalAppointments: 0 };
        entry.totalAppointments += 1;
        const greg = appt.booking_date_greg || parseBookingDateInput(appt.booking_date)?.canonical;
        if (appt.status === 'completed' && appt.payment_status === 'paid_in_person' && greg && greg >= monthStart && greg <= monthEnd) {
          entry.monthlyRevenue += Number(appt.price) || 0;
        }
        aggregates.set(appt.salon_id, entry);
      }
      return aggregates;
    }

    const res = await query<{ salon_id: string; monthly_revenue: string; total_appointments: string }>(
      `WITH bounds AS (
         SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Tehran')::date AS month_start,
                (date_trunc('month', now() AT TIME ZONE 'Asia/Tehran') + interval '1 month - 1 day')::date AS month_end
       )
       SELECT a.salon_id,
              COALESCE(SUM(a.price) FILTER (
                WHERE a.status = 'completed'
                  AND a.payment_status = 'paid_in_person'
                  AND a.booking_date_greg IS NOT NULL
                  AND a.booking_date_greg BETWEEN b.month_start AND b.month_end
              ), 0)::text AS monthly_revenue,
              COUNT(*)::text AS total_appointments
       FROM appointments a CROSS JOIN bounds b
       WHERE a.is_demo = FALSE
         AND a.salon_id = ANY($1::text[])
       GROUP BY a.salon_id`,
      [salonIds],
      client
    );
    for (const row of res.rows) {
      aggregates.set(row.salon_id, {
        monthlyRevenue: parseInt(row.monthly_revenue, 10) || 0,
        totalAppointments: parseInt(row.total_appointments, 10) || 0,
      });
    }
    return aggregates;
  },

  /** Total collected in-person service revenue for the current Tehran calendar month. */
  async getPlatformMonthlyRevenue(client?: PoolClient): Promise<number> {
    const monthStart = tehranMonthStart();
    const monthEnd = tehranMonthEnd(monthStart);

    if (!isDatabaseConfigured()) {
      let total = 0;
      for (const appt of inMemoryAppointments.values()) {
        if (appt.is_demo || appt.status !== 'completed' || appt.payment_status !== 'paid_in_person') continue;
        const canonicalDate = appt.booking_date_greg || parseBookingDateInput(appt.booking_date)?.canonical;
        if (canonicalDate && canonicalDate >= monthStart && canonicalDate <= monthEnd) total += Number(appt.price) || 0;
      }
      return total;
    }

    const result = await query<{ monthly_revenue: string }>(
      `WITH bounds AS (
         SELECT date_trunc('month', now() AT TIME ZONE 'Asia/Tehran')::date AS month_start,
                (date_trunc('month', now() AT TIME ZONE 'Asia/Tehran') + interval '1 month - 1 day')::date AS month_end
       )
       SELECT COALESCE(SUM(a.price) FILTER (
         WHERE a.status = 'completed'
           AND a.payment_status = 'paid_in_person'
           AND a.booking_date_greg IS NOT NULL
           AND a.booking_date_greg BETWEEN bounds.month_start AND bounds.month_end
       ), 0)::text AS monthly_revenue
       FROM appointments a CROSS JOIN bounds
       WHERE a.is_demo = FALSE`,
      [],
      client
    );
    return Number(result.rows[0]?.monthly_revenue || 0) || 0;
  },

  /**
   * Testing helper: clears in-memory appointments
   */
  /**
   * Authoritative Super Admin dashboard metrics.
   * Demo appointments are excluded. Booking value excludes cancelled/no-show
   * rows; collected revenue requires completed + paid_in_person settlement.
   */
  async getPlatformDashboardMetrics(range: PlatformDashboardRange): Promise<PlatformDashboardMetrics> {
    const endDate = tehranToday();
    const todayParts = endDate.split('-').map(Number);
    const startDate = range === '7d'
      ? shiftIsoDate(endDate, -6)
      : range === '30d'
        ? shiftIsoDate(endDate, -29)
        : new Date(Date.UTC(todayParts[0], todayParts[1] - 12, 1, 12)).toISOString().slice(0, 10);
    const monthStart = tehranMonthStart();
    const monthEnd = tehranMonthEnd(monthStart);
    const granularity = range === '12m' ? 'month' : 'day';
    const bucketDates: string[] = [];
    if (granularity === 'month') {
      let cursor = startDate;
      while (cursor <= endDate) {
        bucketDates.push(cursor);
        cursor = shiftIsoMonth(cursor, 1);
      }
    } else {
      for (let offset = 0; offset < (range === '7d' ? 7 : 30); offset += 1) bucketDates.push(shiftIsoDate(startDate, offset));
    }
    const summary = {
      totalAppointments: 0,
      byStatus: { pending: 0, confirmed: 0, completed: 0, cancelled: 0, noShow: 0 },
      bookingValueThisMonth: 0,
      collectedRevenueThisMonth: 0,
    };
    const seriesMap = new Map<string, PlatformDashboardMetrics['series'][number]>(
      bucketDates.map((date) => [date, { date, totalAppointments: 0, appointments: 0, cancelled: 0, noShow: 0, bookingValue: 0, collectedRevenue: 0 }] as const)
    );

    if (!isDatabaseConfigured()) {
      for (const appointment of inMemoryAppointments.values()) {
        if (appointment.is_demo) continue;
        summary.totalAppointments += 1;
        if (appointment.status === 'pending') summary.byStatus.pending += 1;
        else if (appointment.status === 'confirmed') summary.byStatus.confirmed += 1;
        else if (appointment.status === 'completed') summary.byStatus.completed += 1;
        else if (appointment.status === 'cancelled') summary.byStatus.cancelled += 1;
        else if (appointment.status === 'no_show') summary.byStatus.noShow += 1;
        const bookingDate = appointment.booking_date_greg || parseBookingDateInput(appointment.booking_date)?.canonical;
        if (!bookingDate) continue;
        const isBookable = ['pending', 'confirmed', 'completed'].includes(appointment.status);
        const isCollected = appointment.status === 'completed' && appointment.payment_status === 'paid_in_person';
        if (bookingDate >= monthStart && bookingDate <= monthEnd) {
          if (isBookable) summary.bookingValueThisMonth += Number(appointment.price) || 0;
          if (isCollected) summary.collectedRevenueThisMonth += Number(appointment.price) || 0;
        }
        if (bookingDate < startDate || bookingDate > endDate) continue;
        const bucket = granularity === 'month' ? bookingDate.slice(0, 7) + '-01' : bookingDate;
        const point = seriesMap.get(bucket);
        if (!point) continue;
        point.totalAppointments += 1;
        if (appointment.status === 'no_show') point.noShow += 1;
        if (isBookable) {
          point.appointments += 1;
          point.bookingValue += Number(appointment.price) || 0;
        }
        if (appointment.status === 'cancelled') point.cancelled += 1;
        if (isCollected) point.collectedRevenue += Number(appointment.price) || 0;
      }
      return { range, startDate, endDate, granularity, summary, series: bucketDates.map((date) => seriesMap.get(date)!) };
    }

    const [summaryResult, trendResult] = await Promise.all([
      query<{
        total_appointments: string; pending_count: string; confirmed_count: string;
        completed_count: string; cancelled_count: string; no_show_count: string;
        booking_value: string; collected_revenue: string;
      }>(
        `SELECT
           COUNT(*)::text AS total_appointments,
           COUNT(*) FILTER (WHERE status = 'pending')::text AS pending_count,
           COUNT(*) FILTER (WHERE status = 'confirmed')::text AS confirmed_count,
           COUNT(*) FILTER (WHERE status = 'completed')::text AS completed_count,
           COUNT(*) FILTER (WHERE status = 'cancelled')::text AS cancelled_count,
           COUNT(*) FILTER (WHERE status = 'no_show')::text AS no_show_count,
           COALESCE(SUM(price) FILTER (
             WHERE status IN ('pending', 'confirmed', 'completed')
               AND booking_date_greg BETWEEN $1::date AND $2::date
           ), 0)::text AS booking_value,
           COALESCE(SUM(price) FILTER (
             WHERE status = 'completed' AND payment_status = 'paid_in_person'
               AND booking_date_greg BETWEEN $1::date AND $2::date
           ), 0)::text AS collected_revenue
         FROM appointments WHERE is_demo = FALSE`,
        [monthStart, monthEnd]
      ),
      query<{
        bucket: string; total_appointments: string; appointments: string; cancelled: string; no_show: string;
        booking_value: string; collected_revenue: string;
      }>(
        `SELECT
           CASE WHEN $1::text = '12m'
             THEN to_char(date_trunc('month', booking_date_greg)::date, 'YYYY-MM-DD')
             ELSE to_char(booking_date_greg, 'YYYY-MM-DD') END AS bucket,
           COUNT(*)::text AS total_appointments,
           COUNT(*) FILTER (WHERE status IN ('pending', 'confirmed', 'completed'))::text AS appointments,
           COUNT(*) FILTER (WHERE status = 'cancelled')::text AS cancelled,
           COUNT(*) FILTER (WHERE status = 'no_show')::text AS no_show,
           COALESCE(SUM(price) FILTER (WHERE status IN ('pending', 'confirmed', 'completed')), 0)::text AS booking_value,
           COALESCE(SUM(price) FILTER (
             WHERE status = 'completed' AND payment_status = 'paid_in_person'
           ), 0)::text AS collected_revenue
         FROM appointments
         WHERE is_demo = FALSE AND booking_date_greg BETWEEN $2::date AND $3::date
         GROUP BY 1 ORDER BY 1`,
        [range, startDate, endDate]
      ),
    ]);
    const row = summaryResult.rows[0];
    if (row) {
      summary.totalAppointments = Number(row.total_appointments) || 0;
      summary.byStatus = {
        pending: Number(row.pending_count) || 0, confirmed: Number(row.confirmed_count) || 0,
        completed: Number(row.completed_count) || 0, cancelled: Number(row.cancelled_count) || 0,
        noShow: Number(row.no_show_count) || 0,
      };
      summary.bookingValueThisMonth = Number(row.booking_value) || 0;
      summary.collectedRevenueThisMonth = Number(row.collected_revenue) || 0;
    }
    for (const row of trendResult.rows) {
      const point = seriesMap.get(row.bucket);
      if (!point) continue;
      point.totalAppointments = Number(row.total_appointments) || 0;
      point.appointments = Number(row.appointments) || 0;
      point.cancelled = Number(row.cancelled) || 0;
      point.noShow = Number(row.no_show) || 0;
      point.bookingValue = Number(row.booking_value) || 0;
      point.collectedRevenue = Number(row.collected_revenue) || 0;
    }
    return { range, startDate, endDate, granularity, summary, series: bucketDates.map((date) => seriesMap.get(date)!) };
  },

  /**
   * Testing helper: clears in-memory appointments
   */
  _clearInMemory() {
    inMemoryAppointments.clear();
  },

  /**
   * Phase 19 (dev/test reset endpoint support): deletes appointments — and
   * their status history — for the given CLIENT PHONES in whichever store is
   * active. Callers are responsible for allowlisting phones (the dev route
   * enforces the server-side E2E_TEST_PHONE_ALLOWLIST before invoking this).
   */
  async deleteByClientPhones(
    phones: string[],
    client?: PoolClient
  ): Promise<{ appointmentsDeleted: number; historyDeleted: number }> {
    if (phones.length === 0) return { appointmentsDeleted: 0, historyDeleted: 0 };

    if (!isDatabaseConfigured()) {
      // The in-memory adapter has no status-history store (history writes are
      // no-ops there), so only the appointments themselves are removed.
      let appointmentsDeleted = 0;
      for (const appt of [...inMemoryAppointments.values()]) {
        if (!phones.includes(appt.client_phone)) continue;
        inMemoryAppointments.delete(appt.id);
        appointmentsDeleted += 1;
      }
      return { appointmentsDeleted, historyDeleted: 0 };
    }

    const history = await query(
      `DELETE FROM appointment_status_history
       WHERE appointment_id IN (
         SELECT id FROM appointments WHERE client_phone = ANY($1::text[])
       )`,
      [phones],
      client
    );
    const deleted = await query(
      `DELETE FROM appointments WHERE client_phone = ANY($1::text[])`,
      [phones],
      client
    );
    return {
      appointmentsDeleted: deleted.rowCount ?? 0,
      historyDeleted: history.rowCount ?? 0,
    };
  },
};

function shiftIsoDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days, 12)).toISOString().slice(0, 10);
}

function shiftIsoMonth(date: string, months: number): string {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + months, 1, 12)).toISOString().slice(0, 10);
}

/** Today's date in Asia/Tehran as YYYY-MM-DD (the platform business timezone). */
function tehranToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
}

/** First day of the current Asia/Tehran month as YYYY-MM-DD. */
function tehranMonthStart(): string {
  return `${tehranToday().slice(0, 7)}-01`;
}

/** Last day of the current Asia/Tehran month as YYYY-MM-DD. */
function tehranMonthEnd(monthStart: string): string {
  const [y, m] = monthStart.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10);
}
