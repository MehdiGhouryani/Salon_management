import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { requireSalonPermission } from '../middleware/auth.ts';
import { salonRepository } from '../repositories/salonRepository.ts';
import { staffRepository } from '../repositories/staffRepository.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { extractClientIp } from '../services/auth/sessionService.ts';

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
    const { hours } = req.body || {};

    if (!Array.isArray(hours)) {
      res.status(400).json({
        error: 'INVALID_HOURS_FORMAT',
        message: 'ساعات کاری باید به صورت آرایه‌ای از روزها ارسال گردد.',
      });
      return;
    }

    // Validate day of week and times
    for (const h of hours) {
      if (h.dayOfWeek < 0 || h.dayOfWeek > 6) {
        res.status(400).json({
          error: 'INVALID_DAY_OF_WEEK',
          message: 'شماره روز هفته باید بین ۰ (شنبه) تا ۶ (جمعه) باشد.',
        });
        return;
      }
      if (!h.isClosed && h.startTime >= h.endTime) {
        res.status(400).json({
          error: 'INVALID_TIME_RANGE',
          message: 'ساعت شروع کاری باید قبل از ساعت پایان باشد.',
        });
        return;
      }
    }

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
    const { staffId, startDate, endDate, startTime, endTime, reason, exceptionType, isAvailable } = req.body || {};

    if (!startDate || !endDate || !reason) {
      res.status(400).json({
        error: 'MISSING_EXCEPTION_FIELDS',
        message: 'تاریخ شروع، تاریخ پایان و دلیل تعطیلی یا استثنا الزامی هستند.',
      });
      return;
    }

    if (startDate > endDate) {
      res.status(400).json({
        error: 'INVALID_DATE_RANGE',
        message: 'تاریخ شروع نمی‌تواند پس از تاریخ پایان باشد.',
      });
      return;
    }

    try {
      const created = await salonRepository.addAvailabilityException({
        salonId,
        staffId,
        startDate,
        endDate,
        startTime,
        endTime,
        reason: String(reason).trim(),
        exceptionType,
        isAvailable,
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
        details: { salonId, startDate, endDate, reason },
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
