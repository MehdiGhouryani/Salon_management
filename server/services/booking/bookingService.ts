import crypto from 'crypto';
import type { PoolClient } from 'pg';
import { config } from '../../config.ts';
import { withTransaction, isDatabaseConfigured, query } from '../../db/pool.ts';
import { normalizeIranianPhone } from '../../utils/phone.ts';
import { parseBookingDateInput } from '../../utils/jalali.ts';
import {
  resolveBookingScheduleContext,
  assertNotPast,
  isValidHHMM,
  assertScheduleOpen,
  filterEligibleStaff,
  assertStaffEligibleForService,
  effectiveWorkingHours,
  findBlockingException,
  tehranTodayIso,
  timeToMinutes as rulesTimeToMinutes,
} from './bookingRules.ts';
import { bookingGrantService, BookingGrantError } from '../auth/bookingGrantService.ts';
import {
  timeToMinutes,
  minutesToTime,
  addMinutesToTime,
  doIntervalsOverlap,
  IRANIAN_DAY_NAMES,
} from '../../utils/bookingTime.ts';
import { salonRepository, type DbSalon } from '../../repositories/salonRepository.ts';
import { serviceRepository, type DbService } from '../../repositories/serviceRepository.ts';
import { staffRepository, type DbStaff, type DbStaffServiceMapping } from '../../repositories/staffRepository.ts';
import { clientRepository } from '../../repositories/clientRepository.ts';
import { appointmentRepository, type DbAppointment } from '../../repositories/appointmentRepository.ts';
import { auditLogRepository } from '../../repositories/auditLogRepository.ts';
import type { DbUser } from '../../repositories/userRepository.ts';

export class BookingError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: number = 400, code: string = 'BOOKING_ERROR') {
    super(message);
    this.name = 'BookingError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

// In-memory concurrency locks for dev/test environment when DB is not configured
let overrideIsProduction: boolean | null = null;

export function _setTestProductionMode(val: boolean | null) {
  overrideIsProduction = val;
}

class AsyncMutex {
  private queue: Array<() => void> = [];
  private locked = false;

  async acquire(): Promise<() => void> {
    if (!this.locked) {
      this.locked = true;
      return () => this.release();
    }

    return new Promise<() => void>((resolve) => {
      this.queue.push(() => {
        this.locked = true;
        resolve(() => this.release());
      });
    });
  }

  private release(): void {
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) next();
    } else {
      this.locked = false;
    }
  }
}

const mutexMap = new Map<string, AsyncMutex>();

function getMutex(key: string): AsyncMutex {
  let m = mutexMap.get(key);
  if (!m) {
    m = new AsyncMutex();
    mutexMap.set(key, m);
  }
  return m;
}

async function acquireLock(key: string): Promise<() => void> {
  const mutex = getMutex(key);
  return await mutex.acquire();
}

function effectiveServiceTerms(
  service: DbService,
  assignment?: DbStaffServiceMapping
): { price: number; durationMinutes: number } {
  const basePrice = typeof service.price === 'string' ? Number(service.price) : service.price;
  const customPrice = assignment?.custom_price == null ? null : Number(assignment.custom_price);
  const customDuration = assignment?.custom_duration_minutes ?? null;
  return {
    price: customPrice === null ? basePrice : customPrice,
    durationMinutes: customDuration && customDuration > 0 ? customDuration : service.duration_minutes || 60,
  };
}

function assertBookingTimeValidityPublic(bookingTime: string, endTime: string): void {
  if (!isValidHHMM(bookingTime) || !isValidHHMM(endTime)) {
    throw new BookingError('ساعت نوبت معتبر نیست. قالب صحیح: HH:MM (۲۴ ساعته).', 400, 'INVALID_BOOKING_TIME');
  }
}

export const bookingService = {
  /**
   * Calculates live, real available slots for a given salon, service, and date
   */
  async calculateAvailability(
    salonId: string,
    serviceId: string,
    dateStr: string,
    staffId?: string,
    excludeAppointmentId?: string
  ): Promise<{
    isOpen: boolean;
    reason?: string;
    date: string;
    dayOfWeek: number;
    dayName: string;
    serviceDurationMinutes: number;
    serviceName: string;
    servicePrice: number;
    slots: Array<{
      time: string;
      endTime: string;
      available: boolean;
      staffId?: string;
      staffName?: string;
      durationMinutes?: number;
      price?: number;
      conflictReason?: string;
    }>;
  }> {
    const salon = await salonRepository.findById(salonId);
    if (!salon || salon.status !== 'active') {
      throw new BookingError('سالن مورد نظر یافت نشد یا در وضعیت فعال نمی‌باشد.', 404, 'SALON_NOT_FOUND');
    }

    const service = await serviceRepository.findById(serviceId);
    if (!service || service.salon_id !== salonId || !service.is_active) {
      throw new BookingError('خدمت مورد نظر در این سالن یافت نشد یا غیرفعال است.', 404, 'SERVICE_NOT_FOUND');
    }

    const baseTerms = effectiveServiceTerms(service);
    const parsedDay = parseBookingDateInput(dateStr);
    if (!parsedDay) {
      throw new BookingError(
        'تاریخ انتخابی معتبر نیست. قالب صحیح: YYYY-MM-DD یا تاریخ شمسی معتبر.',
        400,
        'INVALID_DATE'
      );
    }
    const canonicalDate = parsedDay.canonical;
    const dayOfWeek = parsedDay.weekday;
    const dayName = IRANIAN_DAY_NAMES[dayOfWeek] || 'نامشخص';

    const closedResponse = (reason: string, terms = baseTerms) => ({
      isOpen: false,
      reason,
      date: canonicalDate,
      dayOfWeek,
      dayName,
      serviceDurationMinutes: terms.durationMinutes,
      serviceName: service.name,
      servicePrice: terms.price,
      slots: [] as Array<{
        time: string;
        endTime: string;
        available: boolean;
        staffId?: string;
        staffName?: string;
        durationMinutes?: number;
        price?: number;
        conflictReason?: string;
      }>,
    });

    const allStaff = await staffRepository.findBySalonId(salonId, true);
    if (allStaff.length === 0) {
      return closedResponse('هیچ متخصصی در حال حاضر در این سالن فعال نمی‌باشد.');
    }

    let targetStaffList: DbStaff[];
    if (staffId && staffId !== 'any') {
      const specificStaff = allStaff.find((member) => member.id === staffId);
      if (!specificStaff) {
        throw new BookingError('متخصص انتخاب شده یافت نشد.', 404, 'STAFF_NOT_FOUND');
      }
      await assertStaffEligibleForService(specificStaff.id, serviceId);
      targetStaffList = [specificStaff];
    } else {
      targetStaffList = await filterEligibleStaff(allStaff, serviceId);
      if (targetStaffList.length === 0) {
        return closedResponse('هیچ متخصص واجد شرایطی برای این خدمت یافت نشد.');
      }
    }

    const assignmentsByStaff = await staffRepository.getAssignedServicesForStaffIds(
      targetStaffList.map((member) => member.id)
    );
    const termsByStaff = new Map<string, { price: number; durationMinutes: number }>();
    for (const member of targetStaffList) {
      const assignment = (assignmentsByStaff.get(member.id) ?? [])
        .find((mapping) => mapping.service_id === serviceId);
      if (assignment) termsByStaff.set(member.id, effectiveServiceTerms(service, assignment));
    }
    targetStaffList = targetStaffList.filter((member) => termsByStaff.has(member.id));
    if (targetStaffList.length === 0) {
      return closedResponse('هیچ متخصص واجد شرایطی برای این خدمت یافت نشد.');
    }

    const responseTerms = targetStaffList.length === 1
      ? termsByStaff.get(targetStaffList[0].id) || baseTerms
      : baseTerms;

    const ctx = await resolveBookingScheduleContext(salonId, serviceId, canonicalDate);
    const salonHours = effectiveWorkingHours(ctx);
    if ('unconfigured' in salonHours) {
      return closedResponse('ساعات کاری این روز برای سالن تنظیم نشده است.', responseTerms);
    }
    if ('closed' in salonHours) {
      return closedResponse(`سالن در روز ${dayName} تعطیل می‌باشد.`, responseTerms);
    }

    const todayIso = tehranTodayIso();
    const nowMinutes = rulesTimeToMinutes(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Tehran',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(new Date())
    );

    const dayStartMinutes = timeToMinutes(salonHours.start);
    const dayEndMinutes = timeToMinutes(salonHours.end);
    const shortestDuration = Math.min(
      ...targetStaffList.map((member) => termsByStaff.get(member.id)!.durationMinutes)
    );
    const maxStartMinutes = dayEndMinutes - shortestDuration;

    const existingAppointments = await appointmentRepository.findBySalonId(salonId, {
      date: canonicalDate,
    });
    const activeAppointments = existingAppointments.filter((appointment) => (
      appointment.status !== 'cancelled' && appointment.id !== excludeAppointmentId
    ));
    const appointmentsByStaff = new Map<string, DbAppointment[]>();
    for (const appointment of activeAppointments) {
      const current = appointmentsByStaff.get(appointment.staff_id);
      if (current) current.push(appointment);
      else appointmentsByStaff.set(appointment.staff_id, [appointment]);
    }

    const resultSlots: Array<{
      time: string;
      endTime: string;
      available: boolean;
      staffId?: string;
      staffName?: string;
      durationMinutes?: number;
      price?: number;
      conflictReason?: string;
    }> = [];

    const stepMinutes = 30;
    for (let current = dayStartMinutes; current <= maxStartMinutes; current += stepMinutes) {
      const slotStart = minutesToTime(current);
      if (canonicalDate < todayIso || (canonicalDate === todayIso && current < nowMinutes)) {
        resultSlots.push({
          time: slotStart,
          endTime: addMinutesToTime(slotStart, baseTerms.durationMinutes),
          available: false,
          conflictReason: 'این زمان گذشته است',
        });
        continue;
      }

      let selected: {
        staff: DbStaff;
        endTime: string;
        terms: { price: number; durationMinutes: number };
      } | null = null;

      for (const member of targetStaffList) {
        const terms = termsByStaff.get(member.id)!;
        const slotEnd = addMinutesToTime(slotStart, terms.durationMinutes);
        if (!isValidHHMM(slotEnd)) continue;

        const staffHours = effectiveWorkingHours(ctx, member.id);
        if ('unconfigured' in staffHours || 'closed' in staffHours) continue;
        if (current < timeToMinutes(staffHours.start)) continue;
        if (current + terms.durationMinutes > timeToMinutes(staffHours.end)) continue;
        if (findBlockingException(ctx, member.id, slotStart, slotEnd)) continue;

        const staffAppointments = appointmentsByStaff.get(member.id) || [];
        const hasConflict = staffAppointments.some((appointment) => {
          const apptEnd = appointment.end_time || addMinutesToTime(appointment.booking_time, 60);
          return doIntervalsOverlap(slotStart, slotEnd, appointment.booking_time, apptEnd);
        });
        if (!hasConflict) {
          selected = { staff: member, endTime: slotEnd, terms };
          break;
        }
      }

      if (selected) {
        resultSlots.push({
          time: slotStart,
          endTime: selected.endTime,
          available: true,
          staffId: selected.staff.id,
          staffName: selected.staff.name,
          durationMinutes: selected.terms.durationMinutes,
          price: selected.terms.price,
        });
      } else {
        resultSlots.push({
          time: slotStart,
          endTime: addMinutesToTime(slotStart, baseTerms.durationMinutes),
          available: false,
          durationMinutes: baseTerms.durationMinutes,
          price: baseTerms.price,
          conflictReason: 'ظرفیت تکمیل است',
        });
      }
    }

    return {
      isOpen: true,
      date: canonicalDate,
      dayOfWeek,
      dayName,
      serviceDurationMinutes: responseTerms.durationMinutes,
      serviceName: service.name,
      servicePrice: responseTerms.price,
      slots: resultSlots,
    };
  },

  /**
   * Atomically creates a validated, authoritative customer booking
   */
  async createBooking(params: {
    salonId: string;
    serviceId: string;
    staffId?: string;
    bookingDate: string;
    bookingTime: string;
    clientName: string;
    clientPhone: string;
    notes?: string;
    user?: DbUser;
    /** Phase 08: guest booking authorization token (booking_verification OTP). */
    bookingGrant?: string;
    /** Phase 09: 'manual' = salon-staff creation path (no grant required). */
    source?: 'public' | 'manual';
    ipAddress: string;
    userAgent: string;
  }): Promise<{
    trackingCode: string;
    appointment: DbAppointment;
  }> {
    // Production Fail-Closed Safeguard:
    // If running in production mode and PostgreSQL is not configured, do not accept fake bookings
    const isProd = overrideIsProduction !== null ? overrideIsProduction : config.isProduction;
    if (isProd && !isDatabaseConfigured()) {
      throw new BookingError(
        'پایگاه داده در محیط عملیاتی پیکربندی نشده است. برای جلوگیری از اتلاف داده‌ها، ثبت نوبت متوقف گردید.',
        503,
        'DATABASE_UNAVAILABLE'
      );
    }

    // 1. Phone Normalization & Validation
    const phoneNorm = normalizeIranianPhone(params.clientPhone);
    if (!phoneNorm.isValid) {
      throw new BookingError(phoneNorm.error || 'شماره موبایل وارد شده نامعتبر است.', 400, 'INVALID_PHONE');
    }

    const clientPhone = phoneNorm.national;
    const clientName = (params.clientName || '').trim();
    if (!clientName || clientName.length < 2) {
      throw new BookingError('نام و نام‌خانوادگی مشتری معتبر نیست.', 400, 'INVALID_CLIENT_NAME');
    }

    // 2-3. Shared rules engine (Phase 09): authoritative salon/service
    // resolution, canonical date, working hours (fail-safe on missing config),
    // exceptions, past-date policy, time validity — identical for every path.
    const ctx = await resolveBookingScheduleContext(
      params.salonId,
      params.serviceId,
      params.bookingDate
    );
    const service = ctx.service;
    const baseTerms = effectiveServiceTerms(service);

    if (!isValidHHMM(params.bookingTime)) {
      throw new BookingError('ساعت نوبت معتبر نیست. قالب صحیح: HH:MM (۲۴ ساعته).', 400, 'INVALID_BOOKING_TIME');
    }
    assertNotPast(ctx.canonicalDate, params.bookingTime);

    const salonHours = effectiveWorkingHours(ctx);
    if ('unconfigured' in salonHours) {
      throw new BookingError(
        'ساعات کاری این روز برای سالن تنظیم نشده است. امکان ثبت نوبت وجود ندارد.',
        400,
        'WORKING_HOURS_NOT_CONFIGURED'
      );
    }
    if ('closed' in salonHours) {
      throw new BookingError('سالن در این روز تعطیل است و امکان رزرو وجود ندارد.', 400, 'SALON_CLOSED');
    }
    const salonException = findBlockingException(ctx);
    if (salonException) {
      throw new BookingError(
        `در این تاریخ امکان پذیرش نوبت وجود ندارد (${salonException.reason || 'تعطیلی یا مرخصی ثبت شده'}).`,
        400,
        'SCHEDULE_EXCEPTION_BLOCKED'
      );
    }
    const canonicalDate = ctx.canonicalDate;

    // 4. Concurrency Protection & Overlap Prevention Execution
    let selectedStaffId = params.staffId;
    const executeAtomicBooking = async (client?: PoolClient): Promise<DbAppointment> => {
      let price = baseTerms.price;
      let durationMinutes = baseTerms.durationMinutes;
      let endTime = '';

      let candidateStaff: DbStaff[];
      if (selectedStaffId && selectedStaffId !== 'any') {
        const selectedStaff = await staffRepository.findById(selectedStaffId, client);
        if (!selectedStaff || selectedStaff.salon_id !== params.salonId || !selectedStaff.is_active) {
          throw new BookingError('متخصص انتخاب شده در این سالن یافت نشد یا غیرفعال است.', 404, 'STAFF_NOT_FOUND');
        }
        candidateStaff = [selectedStaff];
      } else {
        candidateStaff = await staffRepository.findBySalonId(params.salonId, true, client);
      }

      const assignmentsByStaff = await staffRepository.getAssignedServicesForStaffIds(
        candidateStaff.map((member) => member.id),
        client
      );
      const eligibleStaff = candidateStaff.filter((member) =>
        (assignmentsByStaff.get(member.id) ?? []).some((mapping) => mapping.service_id === params.serviceId)
      );

      if (selectedStaffId && selectedStaffId !== 'any' && eligibleStaff.length === 0) {
        throw new BookingError(
          'این خدمت برای متخصص انتخابی فعال نیست. لطفاً متخصص دیگری انتخاب کنید.',
          400,
          'STAFF_NOT_ELIGIBLE_FOR_SERVICE'
        );
      }
      if (eligibleStaff.length === 0) {
        throw new BookingError('در این زمان هیچ متخصص واجد شرایطی برای این خدمت یافت نشد.', 409, 'SLOT_UNAVAILABLE');
      }

      let foundStaff = false;
      for (const member of eligibleStaff) {
        const assignment = (assignmentsByStaff.get(member.id) ?? [])
          .find((mapping) => mapping.service_id === params.serviceId);
        const terms = effectiveServiceTerms(service, assignment);
        const candidateEndTime = addMinutesToTime(params.bookingTime, terms.durationMinutes);

        if (!isValidHHMM(candidateEndTime)) {
          if (selectedStaffId && selectedStaffId !== 'any') {
            throw new BookingError('مدت خدمت از محدوده ساعت معتبر بیشتر است.', 400, 'INVALID_BOOKING_TIME');
          }
          continue;
        }

        const staffHours = effectiveWorkingHours(ctx, member.id);
        const exception = findBlockingException(ctx, member.id, params.bookingTime, candidateEndTime);
        const withinHours = !('unconfigured' in staffHours) && !('closed' in staffHours) &&
          timeToMinutes(params.bookingTime) >= timeToMinutes(staffHours.start) &&
          timeToMinutes(candidateEndTime) <= timeToMinutes(staffHours.end);

        if (selectedStaffId && selectedStaffId !== 'any') {
          if (exception) {
            throw new BookingError(
              `در این تاریخ امکان پذیرش نوبت وجود ندارد (${exception.reason || 'تعطیلی یا مرخصی ثبت شده'}).`,
              400,
              'SCHEDULE_EXCEPTION_BLOCKED'
            );
          }
          if ('unconfigured' in staffHours) {
            throw new BookingError('ساعات کاری این روز برای سالن تنظیم نشده است.', 400, 'WORKING_HOURS_NOT_CONFIGURED');
          }
          if ('closed' in staffHours) {
            throw new BookingError('سالن در این روز تعطیل است و امکان رزرو وجود ندارد.', 400, 'SALON_CLOSED');
          }
          if (!withinHours) {
            throw new BookingError(
              `زمان درخواستی خارج از ساعات کاری (${staffHours.start} الی ${staffHours.end}) می‌باشد.`,
              400,
              'OUTSIDE_WORKING_HOURS'
            );
          }
        } else if (exception || !withinHours) {
          continue;
        }

        const isFree = await appointmentRepository.checkSlotOverlap(
          params.salonId,
          member.id,
          canonicalDate,
          params.bookingTime,
          candidateEndTime,
          undefined,
          client
        );
        if (!isFree) {
          if (selectedStaffId && selectedStaffId !== 'any') {
            throw new BookingError(
              'این بازه زمانی قبلاً رزرو شده است یا با نوبت دیگری تداخل دارد. لطفاً ساعت دیگری را انتخاب کنید.',
              409,
              'SLOT_ALREADY_TAKEN'
            );
          }
          continue;
        }

        selectedStaffId = member.id;
        price = terms.price;
        durationMinutes = terms.durationMinutes;
        endTime = candidateEndTime;
        foundStaff = true;
        break;
      }

      if (!foundStaff || !selectedStaffId || !endTime) {
        throw new BookingError('در این زمان هیچ متخصصی خالی نمی‌باشد.', 409, 'SLOT_UNAVAILABLE');
      }

      // Check for exact duplicate client booking on same day and service to prevent double-clicks
      const duplicateBooking = await appointmentRepository.hasDuplicateClientBooking(
        clientPhone,
        params.salonId,
        params.serviceId,
        canonicalDate,
        params.bookingTime,
        client
      );

      if (duplicateBooking) {
        throw new BookingError('شما قبلاً این نوبت را ثبت کرده‌اید.', 409, 'DUPLICATE_BOOKING');
      }

      // 5. Upsert Client & Salon-Client Record
      const clientRecord = await clientRepository.createOrUpdate(
        {
          phone: clientPhone,
          fullName: clientName,
          notes: params.notes || null,
        },
        client
      );

      await clientRepository.recordBookingVisit(params.salonId, clientRecord.id, price, client);

      // 6. Generate Secure Tracking Code (e.g. GIS-XXXX or NB-XXXXXX)
      const prefix = ctx.salon.slug ? ctx.salon.slug.slice(0, 3).toUpperCase() : 'NB';
      // Phase 07 (R1): 6-digit suffix — 900,000 combinations per salon instead of 9,000.
      const randomCode = crypto.randomInt(100000, 1000000);
      const trackingCode = `${prefix}-${randomCode}`;
      const appointmentId = `apt-${Date.now()}-${crypto.randomInt(100, 999)}`;

      // 7. Persist Appointment in Repository
      const createdAppt = await appointmentRepository.create(
        {
          id: appointmentId,
          trackingCode,
          salonId: params.salonId,
          serviceId: params.serviceId,
          staffId: selectedStaffId,
          clientId: clientRecord.id,
          clientName,
          clientPhone,
          bookingDate: canonicalDate,
          bookingTime: params.bookingTime,
          endTime,
          price,
          paymentMethod: 'in_person',
          paymentStatus: 'pending',
          status: 'confirmed',
          notes: params.notes || null,
          isDemo: config.appMode !== 'production',
        },
        client
      );

      // 8. Record Audit Log (Omit sensitive data / OTP)
      await auditLogRepository.create({
        actor: clientName,
        actorRole: params.source === 'manual' ? 'salon_staff' : 'customer',
        action: params.source === 'manual' ? 'ثبت نوبت حضوری توسط پرسنل سالن' : 'ثبت قطعی نوبت حضوری توسط مشتری',
        target: `Appointment:${createdAppt.id}`,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        severity: 'info',
        category: 'business',
        details: {
          trackingCode,
          salonId: params.salonId,
          serviceId: params.serviceId,
          staffId: selectedStaffId,
          date: canonicalDate,
          time: params.bookingTime,
          price,
        },
      }).catch(() => {});

      return createdAppt;
    };

    // If PostgreSQL is configured, wrap in a database transaction with row locks
    if (isDatabaseConfigured()) {
      return await withTransaction(async (dbClient) => {
        // Phase 08: consume the guest booking grant INSIDE the booking
        // transaction — a failed booking rolls the consumption back and the
        // customer keeps their grant. Phone binding is enforced atomically.
        if (params.bookingGrant) {
          await bookingGrantService.consumeGrant(params.bookingGrant, clientPhone, dbClient);
        }

        // Concurrency hardening (R7): serialize all booking attempts for the same
        // salon + date via a transaction-scoped advisory lock. Without it, two
        // concurrent transactions could both pass the overlap check under READ
        // COMMITTED (snapshot race) for overlapping-but-different start times,
        // which the exact-slot unique constraint does not catch. The lock is
        // released automatically at COMMIT/ROLLBACK.
        await dbClient.query(
          `SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))`,
          [params.salonId, canonicalDate]
        );
        const appointment = await executeAtomicBooking(dbClient);
        return {
          trackingCode: appointment.tracking_code,
          appointment,
        };
      });
    } else {
      // In-Memory Dev/Test: serialize by salon/date, matching the PostgreSQL advisory lock
      const lockKey = `${params.salonId}:${canonicalDate}`;
      const release = await acquireLock(lockKey);
      try {
        if (params.bookingGrant) {
          await bookingGrantService.consumeGrant(params.bookingGrant, clientPhone);
        }
        const appointment = await executeAtomicBooking();
        return {
          trackingCode: appointment.tracking_code,
          appointment,
        };
      } finally {
        release();
      }
    }
  },

  /**
   * Phase 09 — SINGLE reschedule engine used by the salon route.
   * Runs schedule rules (canonical date, working hours for the TARGET staff,
   * exceptions, past-date policy, staff eligibility) and the overlap check
   * INSIDE the same transaction as the move, under the (salon, date) advisory
   * lock — closing the check-then-move TOCTOU the old route had.
   */
  async rescheduleAppointment(params: {
    salonId: string;
    appointmentId: string;
    newDate: string;
    newTime: string;
    newStaffId?: string;
    notes?: string | null;
    actorName?: string;
    actorUserId?: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<DbAppointment> {
    const appt = await appointmentRepository.findById(params.appointmentId);
    if (!appt || appt.salon_id !== params.salonId) {
      throw new BookingError('نوبت مورد نظر یافت نشد.', 404, 'APPOINTMENT_NOT_FOUND');
    }
    if (!['pending', 'confirmed'].includes(appt.status)) {
      throw new BookingError(
        'امکان جابجایی نوبت‌های تکمیل‌شده، لغوشده یا بدون حضور وجود ندارد.',
        409,
        'RESCHEDULE_NOT_ALLOWED'
      );
    }

    const ctx = await resolveBookingScheduleContext(params.salonId, appt.service_id, params.newDate);
    const service = ctx.service;

    const moveAndAudit = async (txClient?: PoolClient): Promise<DbAppointment> => {
      // Re-read the appointment under a row lock after taking the target-day
      // advisory lock. This closes the stale-status and stale-specialist race.
      const current = txClient
        ? await appointmentRepository.findByIdForUpdate(params.appointmentId, txClient)
        : await appointmentRepository.findById(params.appointmentId);
      if (!current || current.salon_id !== params.salonId) {
        throw new BookingError('نوبت مورد نظر یافت نشد.', 404, 'APPOINTMENT_NOT_FOUND');
      }
      if (!['pending', 'confirmed'].includes(current.status)) {
        throw new BookingError(
          'امکان جابجایی نوبت‌های تکمیل‌شده، لغوشده یا بدون حضور وجود ندارد.',
          409,
          'RESCHEDULE_NOT_ALLOWED'
        );
      }

      const targetStaffId = params.newStaffId || current.staff_id;
      const staffChanged = targetStaffId !== current.staff_id;
      const targetStaff = await staffRepository.findById(targetStaffId, txClient);
      if (!targetStaff || targetStaff.salon_id !== params.salonId || !targetStaff.is_active) {
        throw new BookingError('متخصص انتخابی در این سالن یافت نشد یا غیرفعال است.', 404, 'STAFF_NOT_FOUND');
      }

      const assignments = await staffRepository.getAssignedServices(targetStaffId, txClient);
      const assignment = assignments.find((mapping) => mapping.service_id === current.service_id);
      if (!assignment) {
        throw new BookingError(
          'این خدمت برای متخصص انتخابی فعال نیست. لطفاً متخصص دیگری انتخاب کنید.',
          400,
          'STAFF_NOT_ELIGIBLE_FOR_SERVICE'
        );
      }

      const terms = effectiveServiceTerms(service, assignment);
      const endTime = addMinutesToTime(params.newTime, terms.durationMinutes);
      assertBookingTimeValidityPublic(params.newTime, endTime);
      assertNotPast(ctx.canonicalDate, params.newTime);
      assertScheduleOpen(ctx, { staffId: targetStaffId, bookingTime: params.newTime, endTime });

      const free = await appointmentRepository.checkSlotOverlap(
        params.salonId,
        targetStaffId,
        ctx.canonicalDate,
        params.newTime,
        endTime,
        params.appointmentId,
        txClient
      );
      if (!free) {
        throw new BookingError('زمان جدید انتخابی با نوبت دیگری تداخل دارد.', 409, 'SLOT_ALREADY_TAKEN');
      }

      const moved = await appointmentRepository.reschedule(
        params.appointmentId,
        ctx.canonicalDate,
        params.newTime,
        endTime,
        targetStaffId,
        params.actorName,
        params.actorUserId,
        txClient,
        params.notes,
        staffChanged ? terms.price : undefined
      );
      if (!moved) {
        throw new BookingError('خطا در جابجایی نوبت.', 500, 'RESCHEDULE_FAILED');
      }

      await auditLogRepository.create({
        actor: params.actorName || 'مدیر سالن',
        actorRole: 'salon_staff',
        action: `جابجایی زمان نوبت به ${ctx.canonicalDate} ${params.newTime}`,
        target: `Appointment:${params.appointmentId}`,
        ipAddress: params.ipAddress || 'internal',
        userAgent: params.userAgent || 'internal',
        severity: 'info',
        category: 'business',
        details: {
          salonId: params.salonId,
          oldDate: current.booking_date,
          oldTime: current.booking_time,
          newDate: ctx.canonicalDate,
          newTime: params.newTime,
          staffChanged,
          ...(staffChanged ? { newPrice: terms.price } : {}),
          durationMinutes: terms.durationMinutes,
        },
      }, txClient).catch(() => {});

      return moved;
    };

    if (isDatabaseConfigured()) {
      return await withTransaction(async (txClient) => {
        await txClient.query(
          `SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))`,
          [params.salonId, ctx.canonicalDate]
        );
        return await moveAndAudit(txClient);
      });
    }

    const lockKey = `${params.salonId}:${ctx.canonicalDate}`;
    const release = await acquireLock(lockKey);
    const releaseAppointment = await acquireLock(`appointment:${params.appointmentId}`);
    try {
      return await moveAndAudit();
    } finally {
      releaseAppointment();
      release();
    }
  },

  /**
   * Retrieves active and past appointments for authenticated customer
   */
  async getMyBookings(userPhone: string): Promise<DbAppointment[]> {
    const phoneNorm = normalizeIranianPhone(userPhone);
    if (!phoneNorm.isValid) {
      return [];
    }

    const appts = await appointmentRepository.findByClientPhone(phoneNorm.national);
    return appts;
  },

  /**
   * Tracks an appointment by code with verification
   */
  async trackBooking(
    trackingCode: string,
    phone?: string
  ): Promise<DbAppointment | null> {
    const appt = await appointmentRepository.findByTrackingCode(trackingCode);
    if (!appt) return null;

    // Phase 07 (R1): a supplied phone must be VALID and MATCHING — the old
    // code silently skipped the mismatch check for malformed input.
    if (phone !== undefined && phone !== null && String(phone).trim() !== '') {
      const norm = normalizeIranianPhone(String(phone));
      if (!norm.isValid) {
        throw new BookingError('شماره همراه وارد شده معتبر نیست.', 400, 'INVALID_PHONE');
      }
      if (appt.client_phone !== norm.national) {
        throw new BookingError('شماره همراه با مشخصات نوبت تطابق ندارد.', 403, 'PHONE_MISMATCH');
      }
    }

    return appt;
  },

  /**
   * Cancels an appointment requested by the customer
   */
  async cancelBooking(
    trackingCode: string,
    userPhone: string,
    reason: string = 'لغو توسط مشتری'
  ): Promise<DbAppointment> {
    const phoneNorm = normalizeIranianPhone(userPhone);
    if (!phoneNorm.isValid) {
      throw new BookingError('شماره همراه معتبر نیست.', 400, 'INVALID_PHONE');
    }

    const appt = await appointmentRepository.findByTrackingCode(trackingCode);
    if (!appt) {
      throw new BookingError('نوبت مورد نظر با این کد پیگیری یافت نشد.', 404, 'APPOINTMENT_NOT_FOUND');
    }

    // Ownership check: Customer can only cancel their own appointment
    if (appt.client_phone !== phoneNorm.national) {
      throw new BookingError('شما مجاز به لغو این نوبت نمی‌باشید.', 403, 'FORBIDDEN_CANCELLATION');
    }

    if (appt.status === 'cancelled') {
      return appt;
    }

    // Phase 09: completed / no_show appointments are not cancellable by the
    // customer (documented safe rule; no commercial window invented).
    if (!['pending', 'confirmed'].includes(appt.status)) {
      throw new BookingError(
        'امکان لغو این نوبت وجود ندارد (نوبت تکمیل یا بدون حضور ثبت شده است).',
        409,
        'APPOINTMENT_NOT_CANCELLABLE'
      );
    }

    const updated = await appointmentRepository.updateStatus(
      appt.id,
      'cancelled',
      appt.client_name,
      reason
    );

    if (!updated) {
      throw new BookingError('خطا در تغییر وضعیت نوبت.', 500, 'UPDATE_FAILED');
    }

    return updated;
  },
};
