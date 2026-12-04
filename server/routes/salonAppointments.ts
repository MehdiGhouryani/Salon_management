import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { requireSalonPermission } from '../middleware/auth.ts';
import { appointmentRepository, type AppointmentStatus } from '../repositories/appointmentRepository.ts';
import { serviceRepository } from '../repositories/serviceRepository.ts';
import { staffRepository } from '../repositories/staffRepository.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { bookingService } from '../services/booking/bookingService.ts';
import { extractClientIp } from '../services/auth/sessionService.ts';
import { parseBookingDateInput } from '../utils/jalali.ts';

// Mounted beneath salonRouter; tenant params and parent CSRF/membership gates are inherited.
export const salonAppointmentsRouter = express.Router({ mergeParams: true });

/**
 * GET /api/salon/:salonId/appointments
 * Lists appointments strictly scoped to the tenant with optional filters
 */
salonAppointmentsRouter.get('/appointments', async (req: Request, res: Response) => {
  const salonId = String(req.params.salonId);
  const { status, date, staffId, search, from, to } = req.query as Record<string, string | undefined>;
  const limit = Math.min(Math.max(parseInt(String(req.query.limit || '50'), 10) || 50, 1), 200);
  const offset = Math.max(parseInt(String(req.query.offset || '0'), 10) || 0, 0);

  try {
    const searchTerm = (search || '').trim().slice(0, 128);
    const filter = {
      status: status as any,
      date,
      staffId,
      search: searchTerm || undefined,
      // Canonical Gregorian range filters (Phase 10)
      startDate: from,
      endDate: to,
    };
    // Both rows and total use the same server-side filters before pagination.
    const [appointments, total] = await Promise.all([
      appointmentRepository.findBySalonId(salonId, { ...filter, limit, offset }),
      appointmentRepository.countBySalonId(salonId, filter),
    ]);

    // Phase 12: display enrichment — names from the authoritative tables.
    const serviceMap: Record<string, string> = {};
    const staffMap: Record<string, string> = {};
    try {
      const services = await serviceRepository.findBySalonId(salonId, false);
      for (const sv of services) serviceMap[sv.id] = sv.name;
      const staffList = await staffRepository.findBySalonId(salonId, false);
      for (const st of staffList) staffMap[st.id] = st.name;
    } catch {
      // names are best-effort enrichment only
    }

    res.status(200).json({
      success: true,
      appointments: appointments.map((a) => ({
        ...a,
        serviceName: serviceMap[a.service_id] || a.service_id,
        staffName: staffMap[a.staff_id] || a.staff_id,
      })),
      total,
      limit,
      offset,
    });
  } catch (err: any) {
    const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    res.status(statusCode).json({
      error: err?.code || 'APPOINTMENTS_FETCH_ERROR',
      message: err.message || 'خطا در بارگذاری نوبت‌ها.',
    });
  }
});

/**
 * GET /api/salon/:salonId/reports/operations?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Aggregated, tenant-scoped financial and specialist performance report.
 */
salonAppointmentsRouter.get(
  '/reports/operations',
  requireSalonPermission('manage_calendar'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const rawFrom = typeof req.query.from === 'string' ? req.query.from : '';
    const rawTo = typeof req.query.to === 'string' ? req.query.to : '';
    const from = parseBookingDateInput(rawFrom);
    const to = parseBookingDateInput(rawTo);

    if (!from || !to) {
      res.status(400).json({
        error: 'INVALID_REPORT_DATE_RANGE',
        message: 'تاریخ شروع و پایان گزارش را به‌صورت معتبر وارد کنید.',
      });
      return;
    }

    const rangeDays = (Date.parse(to.canonical) - Date.parse(from.canonical)) / 86400000;
    if (rangeDays < 0 || rangeDays > 365) {
      res.status(400).json({
        error: 'REPORT_DATE_RANGE_OUT_OF_BOUNDS',
        message: 'بازه گزارش نباید معکوس یا بیشتر از ۳۶۶ روز باشد.',
      });
      return;
    }

    try {
      const [report, staff] = await Promise.all([
        appointmentRepository.getSalonOperationsReport(salonId, from.canonical, to.canonical),
        staffRepository.findBySalonId(salonId, false),
      ]);
      const staffNames = new Map(staff.map((member) => [member.id, member.name]));

      res.status(200).json({
        success: true,
        range: { from: from.canonical, to: to.canonical },
        summary: report.summary,
        staff: report.staff.map((row) => ({
          ...row,
          staffName: staffNames.get(row.staffId) || 'متخصص حذف‌شده',
        })),
      });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      res.status(statusCode).json({
        error: err?.code || 'SALON_OPERATIONS_REPORT_ERROR',
        message: statusCode >= 500 ? safeInternalErrorMessage(err) : err.message,
      });
    }
  }
);

/**
 * GET /api/salon/:salonId/appointments/availability
 * Returns live manager-side slots, excluding only the appointment being edited.
 */
salonAppointmentsRouter.get(
  '/appointments/availability',
  requireSalonPermission('manage_calendar'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const serviceId = String(req.query.serviceId || '');
    const date = String(req.query.date || '');
    const staffId = String(req.query.staffId || '');
    const excludeAppointmentId = req.query.excludeAppointmentId
      ? String(req.query.excludeAppointmentId)
      : undefined;

    if (!serviceId || !date || !staffId) {
      res.status(400).json({
        error: 'MISSING_PARAMETERS',
        message: 'شناسه خدمت، تاریخ و متخصص برای بررسی ظرفیت الزامی هستند.',
      });
      return;
    }

    try {
      if (excludeAppointmentId) {
        const current = await appointmentRepository.findById(excludeAppointmentId);
        if (!current || current.salon_id !== salonId) {
          res.status(404).json({
            error: 'APPOINTMENT_NOT_FOUND',
            message: 'نوبت مورد ویرایش در این سالن یافت نشد.',
          });
          return;
        }
        if (current.service_id !== serviceId) {
          res.status(400).json({
            error: 'APPOINTMENT_SERVICE_MISMATCH',
            message: 'خدمت درخواست‌شده با خدمت نوبت مورد ویرایش مطابقت ندارد.',
          });
          return;
        }
      }

      const availability = await bookingService.calculateAvailability(
        salonId,
        serviceId,
        date,
        staffId,
        excludeAppointmentId
      );

      res.status(200).json({ success: true, ...availability });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      res.status(statusCode).json({
        error: err?.code || 'AVAILABILITY_CALCULATION_ERROR',
        message: statusCode >= 500
          ? safeInternalErrorMessage(err)
          : err?.message || 'خطا در بررسی ساعت‌های آزاد.',
      });
    }
  }
);

/**
 * GET /api/salon/:salonId/appointments/:appointmentId
 * Retrieves detailed appointment by ID
 */
salonAppointmentsRouter.get('/appointments/:appointmentId', async (req: Request, res: Response): Promise<void> => {
  const salonId = String(req.params.salonId);
  const appointmentId = String(req.params.appointmentId);

  try {
    const appt = await appointmentRepository.findById(appointmentId);
    if (!appt || appt.salon_id !== salonId) {
      res.status(404).json({
        error: 'APPOINTMENT_NOT_FOUND',
        message: 'نوبت مورد نظر یافت نشد.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      appointment: appt,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'APPOINTMENT_FETCH_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * POST /api/salon/:salonId/appointments
 * Manual walk-in / receptionist booking creation with overlap and pricing checks
 */
salonAppointmentsRouter.post(
  '/appointments',
  requireSalonPermission('manage_calendar'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const {
      clientName,
      clientPhone,
      serviceId,
      staffId,
      bookingDate,
      bookingTime,
      notes,
    } = req.body || {};

    if (!clientName || !clientPhone || !serviceId || !staffId || !bookingDate || !bookingTime) {
      res.status(400).json({
        error: 'MISSING_REQUIRED_FIELDS',
        message: 'نام، شماره همراه، خدمت، متخصص، تاریخ و ساعت نوبت الزامی هستند.',
      });
      return;
    }

    // Phase 09: the manual path uses the SAME booking engine as the public
    // path — schedule rules, eligibility, past-date policy, concurrency and
    // transactionality are identical; only the authorization differs
    // (staff session instead of customer grant/session).
    try {
      const created = await bookingService.createBooking({
        source: 'manual',
        salonId,
        serviceId: String(serviceId),
        staffId: String(staffId),
        bookingDate: String(bookingDate),
        bookingTime: String(bookingTime),
        clientName: String(clientName),
        clientPhone: String(clientPhone),
        notes: notes ? `${String(notes).trim()} (ثبت توسط پرسنل سالن)` : undefined,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
      });

      res.status(201).json({
        success: true,
        message: 'نوبت حضوری با موفقیت در سیستم ثبت گردید.',
        appointment: created.appointment,
        trackingCode: created.trackingCode,
      });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      const code = err?.code || 'MANUAL_BOOKING_ERROR';
      res.status(statusCode).json({
        error: code,
        message: err.message || 'خطا در ثبت نوبت.',
      });
    }
  }
);

/**
 * PATCH /api/salon/:salonId/appointments/:appointmentId/status
 * Updates appointment status strictly guarded by salon permissions with transition validation
 */
salonAppointmentsRouter.patch(
  '/appointments/:appointmentId/status',
  requireSalonPermission('manage_calendar'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const appointmentId = String(req.params.appointmentId);
    const { status } = req.body || {};
    const rawReason = req.body?.reason;
    const reason = typeof rawReason === 'string' ? rawReason.trim() : '';

    if (rawReason !== undefined && rawReason !== null && typeof rawReason !== 'string') {
      res.status(400).json({ error: 'INVALID_STATUS_REASON', message: 'دلیل تغییر وضعیت معتبر نیست.' });
      return;
    }
    if (reason.length > 500) {
      res.status(400).json({ error: 'STATUS_REASON_TOO_LONG', message: 'دلیل تغییر وضعیت حداکثر ۵۰۰ نویسه است.' });
      return;
    }
    if (status === 'cancelled' && reason.length < 3) {
      res.status(400).json({
        error: 'CANCELLATION_REASON_REQUIRED',
        message: 'برای لغو نوبت، دلیل واقعی لغو را حداقل با ۳ نویسه وارد کنید.',
      });
      return;
    }

    const allowedStatuses: AppointmentStatus[] = ['confirmed', 'completed', 'cancelled', 'no_show'];
    if (!status || !allowedStatuses.includes(status)) {
      res.status(400).json({
        error: 'INVALID_STATUS',
        message: 'وضعیت ارسالی معتبر نیست.',
      });
      return;
    }

    try {
      const appt = await appointmentRepository.findById(appointmentId);
      if (!appt || appt.salon_id !== salonId) {
        res.status(404).json({
          error: 'APPOINTMENT_NOT_FOUND',
          message: 'نوبت مورد نظر در این سالن یافت نشد.',
        });
        return;
      }

      const updated = await appointmentRepository.updateStatus(
        appointmentId,
        status,
        req.user?.full_name || 'پرسنل سالن',
        reason || undefined,
        req.user?.id
      );

      await auditLogRepository.create({
        actor: req.user?.full_name || 'Staff',
        actorRole: req.user?.platform_role || 'staff',
        action: `تغییر وضعیت نوبت به ${status}`,
        target: `Appointment:${appointmentId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: status === 'cancelled' ? 'warning' : 'info',
        category: 'business',
        details: { salonId, oldStatus: appt.status, newStatus: status, reason },
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'وضعیت نوبت با موفقیت بروزرسانی شد.',
        appointment: updated,
      });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      res.status(statusCode).json({
        error: err?.code || 'APPOINTMENT_UPDATE_ERROR',
        message: err.message || 'خطا در تغییر وضعیت نوبت.',
      });
    }
  }
);

/**
 * PATCH /api/salon/:salonId/appointments/:appointmentId/notes
 * Updates an internal salon note without changing the booking schedule.
 */
salonAppointmentsRouter.patch(
  '/appointments/:appointmentId/notes',
  requireSalonPermission('manage_calendar'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const appointmentId = String(req.params.appointmentId);
    const { notes } = req.body || {};

    if (notes !== null && typeof notes !== 'string') {
      res.status(400).json({ error: 'INVALID_NOTES', message: 'یادداشت نوبت معتبر نیست.' });
      return;
    }
    if (typeof notes === 'string' && notes.length > 1000) {
      res.status(400).json({ error: 'NOTES_TOO_LONG', message: 'یادداشت حداکثر می‌تواند ۱۰۰۰ نویسه باشد.' });
      return;
    }

    try {
      const appointment = await appointmentRepository.findById(appointmentId);
      if (!appointment || appointment.salon_id !== salonId) {
        res.status(404).json({ error: 'APPOINTMENT_NOT_FOUND', message: 'نوبت مورد نظر در این سالن یافت نشد.' });
        return;
      }

      const updated = await appointmentRepository.updateNotes(
        appointmentId,
        typeof notes === 'string' ? notes.trim() || null : null
      );
      if (!updated) {
        res.status(404).json({ error: 'APPOINTMENT_NOT_FOUND', message: 'نوبت مورد نظر یافت نشد.' });
        return;
      }

      await auditLogRepository.create({
        actor: req.user?.full_name || 'پرسنل سالن',
        actorRole: req.user?.platform_role || 'staff',
        action: 'ویرایش یادداشت نوبت',
        target: `Appointment:${appointmentId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'info',
        category: 'business',
        details: { salonId, notesUpdated: true },
      }).catch(() => {});

      res.status(200).json({ success: true, message: 'یادداشت نوبت ذخیره شد.', appointment: updated });
    } catch (err: any) {
      res.status(500).json({
        error: err?.code || 'APPOINTMENT_NOTES_UPDATE_ERROR',
        message: err?.message || 'خطا در ذخیره یادداشت نوبت.',
      });
    }
  }
);

/**
 * PATCH /api/salon/:salonId/appointments/:appointmentId/reschedule
 * Reschedules appointment date/time with conflict validation
 */
salonAppointmentsRouter.patch(
  '/appointments/:appointmentId/reschedule',
  requireSalonPermission('manage_calendar'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const appointmentId = String(req.params.appointmentId);
    const { bookingDate, bookingTime, staffId, notes } = req.body || {};
    const hasNotes = Object.prototype.hasOwnProperty.call(req.body || {}, 'notes');

    if (!bookingDate || !bookingTime) {
      res.status(400).json({
        error: 'MISSING_DATE_TIME',
        message: 'تاریخ و ساعت جدید الزامی است.',
      });
      return;
    }

    if (hasNotes && notes !== null && typeof notes !== 'string') {
      res.status(400).json({ error: 'INVALID_NOTES', message: 'یادداشت نوبت معتبر نیست.' });
      return;
    }
    if (typeof notes === 'string' && notes.length > 1000) {
      res.status(400).json({ error: 'NOTES_TOO_LONG', message: 'یادداشت حداکثر می‌تواند ۱۰۰۰ نویسه باشد.' });
      return;
    }

    // Phase 09: single reschedule engine — schedule rules, staff ownership and
    // eligibility, past-date policy, the (salon, date) advisory lock and the
    // overlap check all run INSIDE the move transaction (closing the old
    // check-then-move TOCTOU).
    try {
      const updated = await bookingService.rescheduleAppointment({
        salonId,
        appointmentId,
        newDate: String(bookingDate),
        newTime: String(bookingTime),
        newStaffId: staffId ? String(staffId) : undefined,
        notes: hasNotes ? (typeof notes === 'string' ? notes.trim() || null : null) : undefined,
        actorName: req.user?.full_name,
        actorUserId: req.user?.id,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
      });

      res.status(200).json({
        success: true,
        message: 'زمان نوبت با موفقیت تغییر یافت.',
        appointment: updated,
      });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      const code = err?.code || 'RESCHEDULE_ERROR';
      res.status(statusCode).json({
        error: code,
        message: err.message || 'خطا در جابجایی نوبت.',
      });
    }
  }
);
