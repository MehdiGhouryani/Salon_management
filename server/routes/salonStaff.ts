import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { requireSalonPermission } from '../middleware/auth.ts';
import { withTransaction } from '../db/pool.ts';
import { staffRepository } from '../repositories/staffRepository.ts';
import { serviceRepository } from '../repositories/serviceRepository.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { extractClientIp } from '../services/auth/sessionService.ts';
import { normalizeIranianPhone } from '../utils/phone.ts';

// Mounted beneath salonRouter; tenant params and parent CSRF/membership gates are inherited.
export const salonStaffRouter = express.Router({ mergeParams: true });

/**
 * GET /api/salon/:salonId/staff
 * Lists salon staff members and assigned services
 */
salonStaffRouter.get('/staff', async (req: Request, res: Response): Promise<void> => {
  const salonId = String(req.params.salonId);
  const includeInactive = req.query.includeInactive === 'true';

  try {
    const staff = await staffRepository.findBySalonId(salonId, !includeInactive);
    
    // One batched mapping lookup keeps this endpoint at a constant query count.
    const assignmentsByStaff = await staffRepository.getAssignedServicesForStaffIds(
      staff.map((member) => member.id)
    );
    const staffWithServices = staff.map((member) => {
      const assigned = assignmentsByStaff.get(member.id) ?? [];
      return {
        ...member,
        assignedServicesCount: assigned.length,
        assignedServiceIds: assigned.map((mapping) => mapping.service_id),
      };
    });

    res.status(200).json({
      success: true,
      count: staffWithServices.length,
      staff: staffWithServices,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'STAFF_FETCH_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * POST /api/salon/:salonId/staff
 * Adds new specialist to the salon
 */
salonStaffRouter.post(
  '/staff',
  requireSalonPermission('manage_staff'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const { name, phone, role, specialty, avatarUrl, rating, isActive } = req.body || {};

    if (!name || !role) {
      res.status(400).json({
        error: 'INVALID_STAFF_DATA',
        message: 'نام و عنوان شغلی متخصص الزامی هستند.',
      });
      return;
    }

    try {
      const staffId = `stf-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const created = await staffRepository.create({
        id: staffId,
        salonId,
        name: String(name).trim(),
        phone: phone ? normalizeIranianPhone(String(phone)).national : null,
        role: String(role).trim(),
        specialty: specialty ? String(specialty).trim() : null,
        avatarUrl: avatarUrl ? String(avatarUrl).trim() : null,
        rating: rating ? Number(rating) : 5.0,
        isActive: isActive !== false,
      });

      await auditLogRepository.create({
        actor: req.user?.full_name || 'مدیر سالن',
        actorRole: req.user?.platform_role || 'salon_manager',
        action: `افزودن پرسنل جدید: ${name}`,
        target: `Staff:${staffId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'info',
        category: 'business',
        details: { salonId, staffId, name, role },
      }).catch(() => {});

      res.status(201).json({
        success: true,
        message: 'پرسنل جدید با موفقیت اضافه شد.',
        staff: created,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'STAFF_CREATE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);

/**
 * PATCH /api/salon/:salonId/staff/:staffId
 * Updates staff member details
 */
salonStaffRouter.patch(
  '/staff/:staffId',
  requireSalonPermission('manage_staff'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const staffId = String(req.params.staffId);
    const { name, phone, role, specialty, avatarUrl, rating, isActive } = req.body || {};

    try {
      const existing = await staffRepository.findById(staffId);
      if (!existing || existing.salon_id !== salonId) {
        res.status(404).json({
          error: 'STAFF_NOT_FOUND',
          message: 'پرسنل مورد نظر در این سالن یافت نشد.',
        });
        return;
      }

      const updated = await staffRepository.update(staffId, {
        name,
        phone: phone ? normalizeIranianPhone(String(phone)).national : undefined,
        role,
        specialty,
        avatarUrl,
        rating,
        isActive,
      });

      await auditLogRepository.create({
        actor: req.user?.full_name || 'مدیر سالن',
        actorRole: req.user?.platform_role || 'salon_manager',
        action: `ویرایش پرسنل: ${existing.name}`,
        target: `Staff:${staffId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'info',
        category: 'business',
        details: { salonId, staffId, updatedFields: Object.keys(req.body || {}) },
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'مشخصات پرسنل با موفقیت بروزرسانی شد.',
        staff: updated,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'STAFF_UPDATE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);

/**
 * POST /api/salon/:salonId/staff/:staffId/services
 * Maps services offered by this specialist
 */
salonStaffRouter.post(
  '/staff/:staffId/services',
  requireSalonPermission('manage_staff'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const staffId = String(req.params.staffId);
    const { serviceIds, serviceId, customPrice, customDuration, isPrimary } = req.body || {};

    try {
      const staff = await staffRepository.findById(staffId);
      if (!staff || staff.salon_id !== salonId) {
        res.status(404).json({
          error: 'STAFF_NOT_FOUND',
          message: 'پرسنل مورد نظر یافت نشد.',
        });
        return;
      }

      if (serviceIds !== undefined && !Array.isArray(serviceIds)) {
        res.status(400).json({
          error: 'INVALID_SERVICE_IDS',
          message: 'فهرست خدمات باید به صورت آرایه ارسال شود.',
        });
        return;
      }

      const requestedIds: unknown[] = Array.isArray(serviceIds)
        ? serviceIds
        : serviceId
          ? [serviceId]
          : [];
      const normalizedIds = requestedIds.map((value) =>
        typeof value === 'string' ? value.trim() : ''
      );
      if (normalizedIds.length === 0 || normalizedIds.some((id) => !id)) {
        res.status(400).json({
          error: 'MISSING_SERVICE_IDS',
          message: 'حداقل یک شناسه خدمت معتبر الزامی است.',
        });
        return;
      }
      const uniqueIds = Array.from(new Set(normalizedIds));
      const singleServiceOptions = !Array.isArray(serviceIds);

      const parsedCustomPrice =
        customPrice === undefined || customPrice === null ? null : Number(customPrice);
      const parsedCustomDuration =
        customDuration === undefined || customDuration === null ? null : Number(customDuration);
      if (
        (parsedCustomPrice !== null && (!Number.isFinite(parsedCustomPrice) || parsedCustomPrice < 0)) ||
        (parsedCustomDuration !== null && (!Number.isFinite(parsedCustomDuration) || parsedCustomDuration <= 0))
      ) {
        res.status(400).json({
          error: 'INVALID_SERVICE_OVERRIDE',
          message: 'قیمت اختصاصی باید صفر یا بیشتر و مدت اختصاصی باید بزرگ‌تر از صفر باشد.',
        });
        return;
      }

      // Validate the full requested set before writing anything. This prevents
      // a partially applied bulk request and blocks cross-salon service IDs.
      const servicesInSalon = await serviceRepository.findByIdsForSalon(salonId, uniqueIds);
      if (servicesInSalon.length !== uniqueIds.length) {
        res.status(404).json({
          error: 'SERVICE_NOT_FOUND',
          message: 'یک یا چند خدمت در فهرست خدمات همین سالن یافت نشد.',
        });
        return;
      }

      await withTransaction(async (client) => {
        const currentAssignments = await staffRepository.getAssignedServices(staffId, client);
        const currentByServiceId = new Map(
          currentAssignments.map((assignment) => [assignment.service_id, assignment])
        );

        for (const requestedId of uniqueIds) {
          const existing = currentByServiceId.get(requestedId);
          if (!singleServiceOptions && existing) continue;

          if (singleServiceOptions) {
            // Omitted override fields mean "leave unchanged"; explicit null clears
            // an override. This prevents a partial update from erasing other fields.
            await staffRepository.assignService(
              staffId,
              requestedId,
              customPrice === undefined
                ? (existing?.custom_price == null ? null : Number(existing.custom_price))
                : parsedCustomPrice,
              customDuration === undefined ? existing?.custom_duration_minutes ?? null : parsedCustomDuration,
              isPrimary === undefined ? existing?.is_primary ?? false : isPrimary === true,
              client
            );
          } else if (!existing) {
            await staffRepository.assignService(staffId, requestedId, null, null, false, client);
          }
        }

        await auditLogRepository.create({
          actor: req.user?.full_name || 'مدیر سالن',
          actorRole: req.user?.platform_role || 'salon_manager',
          action: 'اتصال خدمت به متخصص سالن',
          target: `Staff:${staffId}`,
          ipAddress: extractClientIp(req),
          userAgent: String(req.headers['user-agent'] || 'Unknown'),
          severity: 'info',
          category: 'business',
          details: { salonId, staffId, serviceIds: uniqueIds },
        }, client);
      });

      res.status(200).json({
        success: true,
        message: 'خدمات پرسنل با موفقیت اختصاص داده شد.',
      });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      res.status(statusCode).json({
        error: err?.code || 'STAFF_SERVICES_ASSIGN_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);


/**
 * PUT /api/salon/:salonId/staff/:staffId/services
 * Replaces the specialist's complete service assignment set atomically.
 * An empty serviceIds array clears all assignments.
 */
salonStaffRouter.put(
  '/staff/:staffId/services',
  requireSalonPermission('manage_staff'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const staffId = String(req.params.staffId);
    const { serviceIds } = req.body || {};

    if (!Array.isArray(serviceIds)) {
      res.status(400).json({
        error: 'INVALID_SERVICE_IDS',
        message: 'فهرست خدمات باید به صورت آرایه ارسال شود.',
      });
      return;
    }

    const normalizedIds = serviceIds.map((value: unknown) =>
      typeof value === 'string' ? value.trim() : ''
    );
    if (normalizedIds.some((id: string) => !id)) {
      res.status(400).json({
        error: 'INVALID_SERVICE_IDS',
        message: 'شناسه هر خدمت باید معتبر باشد.',
      });
      return;
    }
    const uniqueIds = Array.from(new Set(normalizedIds));

    try {
      const staff = await staffRepository.findById(staffId);
      if (!staff || staff.salon_id !== salonId) {
        res.status(404).json({
          error: 'STAFF_NOT_FOUND',
          message: 'پرسنل مورد نظر در این سالن یافت نشد.',
        });
        return;
      }

      const servicesInSalon = await serviceRepository.findByIdsForSalon(salonId, uniqueIds);
      if (servicesInSalon.length !== uniqueIds.length) {
        res.status(404).json({
          error: 'SERVICE_NOT_FOUND',
          message: 'یک یا چند خدمت در فهرست خدمات همین سالن یافت نشد.',
        });
        return;
      }

      await withTransaction(async (client) => {
        const currentAssignments = await staffRepository.getAssignedServices(staffId, client);
        const desired = new Set(uniqueIds);

        for (const assignment of currentAssignments) {
          if (!desired.has(assignment.service_id)) {
            await staffRepository.removeServiceAssignment(staffId, assignment.service_id, client);
          }
        }

        const currentServiceIds = new Set(currentAssignments.map((assignment) => assignment.service_id));
        for (const requestedId of uniqueIds) {
          if (!currentServiceIds.has(requestedId)) {
            await staffRepository.assignService(staffId, requestedId, null, null, false, client);
          }
        }

        await auditLogRepository.create({
          actor: req.user?.full_name || 'مدیر سالن',
          actorRole: req.user?.platform_role || 'salon_manager',
          action: 'بروزرسانی فهرست خدمات متخصص',
          target: 'Staff:' + staffId,
          ipAddress: extractClientIp(req),
          userAgent: String(req.headers['user-agent'] || 'Unknown'),
          severity: 'info',
          category: 'business',
          details: { salonId, staffId, serviceIds: uniqueIds },
        }, client);
      });

      const assignedServices = await staffRepository.getAssignedServices(staffId);
      res.status(200).json({
        success: true,
        message: 'فهرست خدمات متخصص با موفقیت بروزرسانی شد.',
        assignedServiceIds: assignedServices.map((assignment) => assignment.service_id),
        assignedServices,
      });
    } catch (err: any) {
      const statusCode = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      res.status(statusCode).json({
        error: err?.code || 'STAFF_SERVICES_UPDATE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);
