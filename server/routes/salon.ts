import express from 'express';
import { salonSupportRouter } from './salonSupport.ts';
import { salonSubscriptionRouter } from './salonSubscription.ts';
import { salonAppointmentsRouter } from './salonAppointments.ts';
import { salonCustomersRouter } from './salonCustomers.ts';
import { salonServicesRouter } from './salonServices.ts';
import { salonStaffRouter } from './salonStaff.ts';
import { salonScheduleRouter } from './salonSchedule.ts';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import type { Request, Response } from 'express';
import { requireSalonMembership, requireSalonPermission, csrfProtection } from '../middleware/auth.ts';
import { salonRepository } from '../repositories/salonRepository.ts';
import { appointmentRepository } from '../repositories/appointmentRepository.ts';
import { serviceRepository } from '../repositories/serviceRepository.ts';
import { staffRepository } from '../repositories/staffRepository.ts';
import { clientRepository } from '../repositories/clientRepository.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { bookingService } from '../services/booking/bookingService.ts';
import { extractClientIp } from '../services/auth/sessionService.ts';
import { parseBookingDateInput } from '../utils/jalali.ts';
import { calculateStaffCapacity } from '../utils/salonCapacity.ts';

/** Canonical "today" in the Asia/Tehran business timezone (Gregorian YYYY-MM-DD). */
function tehranTodayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tehran' }).format(new Date());
}

export const salonRouter = express.Router({ mergeParams: true });

// Apply anti-CSRF protection to all state-changing salon operations
salonRouter.use(csrfProtection);

// Strict salon tenant membership gate: user must be verified owner, manager, or staff of this salon
salonRouter.use(requireSalonMembership('owner', 'manager', 'staff'));

// Dedicated tenant-scoped routers keep support and billing concerns isolated.
salonRouter.use('/support', salonSupportRouter);
salonRouter.use('/', salonSubscriptionRouter);

/**
 * GET /api/salon/:salonId/profile
 * Accesses tenant profile verifying tenant boundary
 */
salonRouter.get('/profile', async (req: Request, res: Response): Promise<void> => {
  const salonId = String(req.params.salonId);

  try {
    const salon = await salonRepository.findById(salonId);
    if (!salon) {
      res.status(404).json({
        error: 'SALON_NOT_FOUND',
        message: 'سالن مورد نظر یافت نشد.',
      });
      return;
    }

    res.status(200).json({
      success: true,
      salon,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'SALON_FETCH_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * PATCH /api/salon/:salonId/profile (or showcase)
 * Updates public showcase and profile details
 */
salonRouter.patch(
  '/profile',
  requireSalonPermission('manage_settings'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { tagline, phone, address, city, bannerImage, galleryImages, features } = body;
    for (const key of ['onlineBookingEnabled', 'smsNotificationsEnabled'] as const) {
      if (Object.prototype.hasOwnProperty.call(body, key) && typeof body[key] !== 'boolean') {
        res.status(400).json({
          error: 'INVALID_SALON_PREFERENCE',
          message: 'مقدار تنظیمات سالن باید فعال یا غیرفعال باشد.',
        });
        return;
      }
    }

    try {
      const updated = await salonRepository.update(salonId, {
        tagline,
        phone,
        address,
        city,
        bannerImage,
        galleryImages,
        features,
        onlineBookingEnabled: body.onlineBookingEnabled,
        smsNotificationsEnabled: body.smsNotificationsEnabled,
      });

      if (!updated) {
        res.status(404).json({
          error: 'SALON_NOT_FOUND',
          message: 'سالن یافت نشد.',
        });
        return;
      }

      await auditLogRepository.create({
        actor: req.user?.full_name || 'مدیر سالن',
        actorRole: req.user?.platform_role || 'salon_manager',
        action: 'ویرایش مشخصات ویترین و پروفایل سالن',
        target: `Salon:${salonId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'info',
        category: 'business',
        details: { salonId, updatedFields: Object.keys(req.body || {}) },
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'اطلاعات سالن با موفقیت بروزرسانی شد.',
        salon: updated,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'SALON_UPDATE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);

/**
 * GET /api/salon/:salonId/dashboard/overview
 * Real server-side operational dashboard metrics:
 * Today's appointments, capacity, cashflow settlement, and urgent pending actions
 */
salonRouter.get('/dashboard/overview', async (req: Request, res: Response): Promise<void> => {
  const salonId = String(req.params.salonId);
  // Canonical target date: Asia/Tehran "today" (Gregorian YYYY-MM-DD) unless a
  // valid explicit date is supplied. Jalali/ISO input is validated once here.
  const requestedDate = req.query.date ? parseBookingDateInput(String(req.query.date)) : null;
  const targetDateStr = requestedDate
    ? requestedDate.canonical
    : tehranTodayIso();

  try {
    const currentTimeTehran = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tehran',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date());

    const [dashboardAppointments, allWorkingHours, staffList, serviceList] = await Promise.all([
      appointmentRepository.findDashboardAppointments(salonId, targetDateStr, currentTimeTehran),
      salonRepository.getAllWorkingHours(salonId),
      staffRepository.findBySalonId(salonId, true),
      serviceRepository.findBySalonId(salonId, false),
    ]);
    const { todayAppointments, upcomingAppointments } = dashboardAppointments;

    // Saturday-first weekday of the canonical target date (TZ-independent)
    const dayOfWeek = requestedDate
      ? requestedDate.weekday
      : parseBookingDateInput(targetDateStr)!.weekday;
    const todayWorkingHour = allWorkingHours.find(
      (workingHour) => workingHour.staff_id === null && workingHour.day_of_week === dayOfWeek
    );

    // Filter appointments for target date — canonical Gregorian comparison
    // (in-memory rows store canonical strings since Phase 06; legacy Jalali
    // strings from older dev sessions no longer alias the same day).
    const completedAppts = todayAppointments.filter((a) => a.status === 'completed');
    const confirmedAppts = todayAppointments.filter((a) => a.status === 'confirmed');
    const pendingAppts = todayAppointments.filter((a) => a.status === 'pending');
    const cancelledAppts = todayAppointments.filter((a) => a.status === 'cancelled');
    const noShowAppts = todayAppointments.filter((a) => a.status === 'no_show');

    const totalCollectedRevenue = completedAppts.filter((a) => a.payment_status === 'paid_in_person').reduce((sum, a) => sum + Number(a.price || 0), 0);
    const pendingCollectionRevenue = confirmedAppts.filter((a) => a.payment_status === 'pending').reduce((sum, a) => sum + Number(a.price || 0), 0);

    // Theoretical 60-minute capacity is calculated per active specialist:
    // staff-specific hours override the salon-wide schedule; no staff means 0.
    const capacity = calculateStaffCapacity(
      staffList.map((member) => member.id),
      allWorkingHours,
      dayOfWeek
    );
    const { maxCapacitySlots } = capacity;
    const activeBookingsCount = completedAppts.length + confirmedAppts.length;
    const capacityUsagePercent = maxCapacitySlots > 0
      ? Math.min(100, Math.round((activeBookingsCount / maxCapacitySlots) * 100))
      : 0;

    // Urgent actions: pending appointments awaiting review
    const urgentActions = pendingAppts.map((a) => ({
      appointmentId: a.id,
      trackingCode: a.tracking_code,
      clientName: a.client_name,
      clientPhone: a.client_phone,
      bookingTime: a.booking_time,
      price: a.price,
      action: 'نیازمند تایید مدیر سالن',
    }));
    const serviceNames = new Map(serviceList.map((service) => [service.id, service.name]));
    const staffNames = new Map(staffList.map((member) => [member.id, member.name]));
    const mapDashboardAppointment = (appointment: typeof todayAppointments[number]) => ({
      id: appointment.id,
      trackingCode: appointment.tracking_code,
      salonId: appointment.salon_id,
      salonName: '',
      serviceId: appointment.service_id,
      staffId: appointment.staff_id,
      serviceName: serviceNames.get(appointment.service_id) || appointment.service_id,
      serviceCategory: '',
      staffName: staffNames.get(appointment.staff_id) || appointment.staff_id,
      clientName: appointment.client_name,
      clientPhone: appointment.client_phone,
      date: appointment.booking_date_greg || appointment.booking_date,
      time: appointment.booking_time,
      price: Number(appointment.price || 0),
      paymentMethod: appointment.payment_method || 'in_person',
      createdAt: appointment.created_at,
      status: appointment.status,
      cancellationReason: appointment.cancellation_reason || undefined,
      endTime: appointment.end_time,
      notes: appointment.notes,
    });

    res.status(200).json({
      success: true,
      date: targetDateStr,
      metrics: {
        todayAppointmentsCount: todayAppointments.length,
        activeBookingsCount,
        completedCount: completedAppts.length,
        confirmedCount: confirmedAppts.length,
        pendingCount: pendingAppts.length,
        cancelledCount: cancelledAppts.length,
        noShowCount: noShowAppts.length,
        totalCollectedRevenue,
        pendingCollectionRevenue,
        totalEstimatedRevenue: totalCollectedRevenue + pendingCollectionRevenue,
        maxCapacitySlots,
        capacityUsagePercent,
        isClosedToday: capacity.isClosedToday,
        workingHours: capacity.isClosedToday
          ? 'تعطیل'
          : todayWorkingHour && !todayWorkingHour.is_closed
            ? `${todayWorkingHour.start_time} الی ${todayWorkingHour.end_time}`
            : 'برنامه اختصاصی متخصصان',
      },
      urgentActions,
      // Both collections use the same DTO so the frontend renders them
      // without lossy snake_case/camelCase conversions.
      upcomingAppointments: upcomingAppointments.map(mapDashboardAppointment),
      todayAppointments: todayAppointments.map(mapDashboardAppointment),
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'DASHBOARD_OVERVIEW_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

// Domain routers inherit tenant params, CSRF and salon membership from this parent.
salonRouter.use('/', salonAppointmentsRouter);
salonRouter.use('/', salonCustomersRouter);
salonRouter.use('/', salonServicesRouter);
salonRouter.use('/', salonStaffRouter);
salonRouter.use('/', salonScheduleRouter);
