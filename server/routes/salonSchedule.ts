import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { requireSalonPermission } from '../middleware/auth.ts';
import { salonRepository } from '../repositories/salonRepository.ts';
import { staffRepository } from '../repositories/staffRepository.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { extractClientIp } from '../services/auth/sessionService.ts';
import { isValidIsoDateOnly, validateWorkingHoursInput } from '../utils/scheduleValidation.ts';

// Mounted beneath salonRouter; tenant params and parent CSRF/membership gates are inherited.
export const salonScheduleRouter = express.Router({ mergeParams: true });

/**
 * GET /api/salon/:salonId/working-hours
 * Gets weekly working hours and scheduled exceptions
 */
salonScheduleRouter.get('/working-hours', async (req: Request, res: Response): Promise<void> => {
  const salonId = String(req.params.salonId);

  try {
    const [hours, exceptions, staffList] = await Promise.all([
      salonRepository.getWorkingHours(salonId),
      salonRepository.getAllAvailabilityExceptions(salonId),
      staffRepository.findBySalonId(salonId, true),
    ]);

    // Phase 10: staff-level hours included so the panel can edit them
    const staffHours = await Promise.all(
      staffList.map(async (st) => ({
        staffId: st.id,
        staffName: st.name,
        hours: await salonRepository.getStaffWorkingHours(salonId, st.id),
      }))
    );

    res.status(200).json({
      success: true,
      workingHours: hours,
      staffHours,
      exceptions,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'WORKING_HOURS_FETCH_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * PUT /api/salon/:salonId/working-hours
 * Configures weekly operating schedule
 */
salonScheduleRouter.put(
  '/working-hours',
  requireSalonPermission('manage_settings'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const validation = validateWorkingHoursInput(req.body?.hours);
    if (!validation.valid) {
      res.status(400).json({ error: validation.code, message: validation.message });
      return;
    }
    const hours = validation.hours;

    try {
      await salonRepository.setWorkingHours(salonId, hours);

      await auditLogRepository.create({
        actor: req.user?.full_name || 'مدیر سالن',
        actorRole: req.user?.platform_role || 'salon_manager',
        action: 'بروزرسانی ساعات کاری هفتگی سالن',
        target: `Salon:${salonId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'info',
        category: 'business',
        details: { salonId, updatedDaysCount: hours.length },
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'ساعات کاری سالن با موفقیت ذخیره شد.',
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'WORKING_HOURS_UPDATE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);

/**
 * POST /api/salon/:salonId/exceptions
 * Adds schedule exception (holiday, leave, special operating hours)
 */
salonScheduleRouter.post(
  '/exceptions',
  requireSalonPermission('manage_settings'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {};
    const rawStaffId = body.staffId;
    const startDate = body.startDate;
    const endDate = body.endDate;
    const startTime = body.startTime;
    const endTime = body.endTime;
    const rawReason = body.reason;
    const rawExceptionType = body.exceptionType ?? 'holiday';
    const rawIsAvailable = body.isAvailable ?? false;

    if (!isValidIsoDateOnly(startDate) || !isValidIsoDateOnly(endDate) ||
        typeof rawReason !== 'string' || !rawReason.trim() || rawReason.trim().length > 255) {
      res.status(400).json({
        error: 'INVALID_EXCEPTION_FIELDS',
        message: 'تاریخ معتبر، دلیل الزامی و حداکثر ۲۵۵ نویسه‌ای لازم است.',
      });
      return;
    }
    if (startDate > endDate) {
      res.status(400).json({ error: 'INVALID_DATE_RANGE', message: 'تاریخ شروع نمی‌تواند پس از تاریخ پایان باشد.' });
      return;
    }

    const hasStartTime = startTime !== undefined && startTime !== null && startTime !== '';
    const hasEndTime = endTime !== undefined && endTime !== null && endTime !== '';
    const timePattern = /^(?:[01]\\d|2[0-3]):[0-5]\\d$/;
    if (hasStartTime !== hasEndTime || (hasStartTime && (
      typeof startTime !== 'string' || typeof endTime !== 'string' ||
      !timePattern.test(startTime) || !timePattern.test(endTime) || startTime >= endTime
    ))) {
      res.status(400).json({
        error: 'INVALID_EXCEPTION_TIME_RANGE',
        message: 'برای استثنای ساعتی، زمان شروع و پایان معتبر لازم است و شروع باید قبل از پایان باشد.',
      });
      return;
    }

    const allowedExceptionTypes = new Set(['holiday', 'sick_leave', 'personal', 'special_hours', 'emergency']);
    if (typeof rawExceptionType !== 'string' || !allowedExceptionTypes.has(rawExceptionType)) {
      res.status(400).json({ error: 'INVALID_EXCEPTION_TYPE', message: 'نوع استثنای تقویم معتبر نیست.' });
      return;
    }
    if (typeof rawIsAvailable !== 'boolean' || rawIsAvailable) {
      res.status(400).json({
        error: 'UNSUPPORTED_AVAILABLE_EXCEPTION',
        message: 'ثبت بازه کاری اضافه هنوز پشتیبانی نمی‌شود؛ فقط تعطیلی، مرخصی و بازه‌های غیرقابل رزرو قابل ثبت هستند.',
      });
      return;
    }
    if (rawStaffId !== undefined && rawStaffId !== null && (typeof rawStaffId !== 'string' || !rawStaffId.trim())) {
      res.status(400).json({ error: 'INVALID_EXCEPTION_STAFF', message: 'شناسه متخصص معتبر نیست.' });
      return;
    }

    const staffId = typeof rawStaffId === 'string' ? rawStaffId.trim() : null;
    const normalizedStartTime = hasStartTime ? startTime as string : null;
    const normalizedEndTime = hasEndTime ? endTime as string : null;
    const reason = rawReason.trim();
    const exceptionType = rawExceptionType;
    const isAvailable = false;

    try {
      if (staffId) {
        const staff = await staffRepository.findById(staffId);
        if (!staff || staff.salon_id !== salonId) {
          res.status(404).json({ error: 'STAFF_NOT_FOUND', message: 'متخصص برای این سالن یافت نشد.' });
          return;
        }
      }

      const created = await salonRepository.addAvailabilityException({
        salonId, staffId, startDate, endDate,
        startTime: normalizedStartTime, endTime: normalizedEndTime,
        reason, exceptionType, isAvailable,
      });

      await auditLogRepository.create({
        actor: req.user?.full_name || 'مدیر سالن',
        actorRole: req.user?.platform_role || 'salon_manager',
        action: `افزودن استثنا/تعطیلی: ${reason}`,
        target: `Exception:${created.id}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'info',
        category: 'business',
        details: { salonId, staffId, startDate, endDate, startTime: normalizedStartTime, endTime: normalizedEndTime, exceptionType, reason },
      }).catch(() => {});

      res.status(201).json({
        success: true,
        message: 'استثنای تقویم با موفقیت ثبت شد.',
        exception: created,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'EXCEPTION_CREATE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);

/**
 * DELETE /api/salon/:salonId/exceptions/:exceptionId
 * Deletes schedule exception
 */
salonScheduleRouter.delete(
  '/exceptions/:exceptionId',
  requireSalonPermission('manage_settings'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const exceptionId = String(req.params.exceptionId);

    try {
      const deleted = await salonRepository.deleteAvailabilityException(salonId, exceptionId);
      if (!deleted) {
        res.status(404).json({
          error: 'EXCEPTION_NOT_FOUND',
          message: 'استثنای مورد نظر یافت نشد.',
        });
        return;
      }

      await auditLogRepository.create({
        actor: req.user?.full_name || 'مدیر سالن',
        actorRole: req.user?.platform_role || 'salon_manager',
        action: `حذف استثنای تقویم (${exceptionId})`,
        target: `Exception:${exceptionId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'info',
        category: 'business',
        details: { salonId, exceptionId },
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'استثنای تقویم با موفقیت حذف گردید.',
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'EXCEPTION_DELETE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);
