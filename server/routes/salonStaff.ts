import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { requireSalonPermission } from '../middleware/auth.ts';
import { staffRepository } from '../repositories/staffRepository.ts';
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
    
    // Attach assigned services count
    const staffWithServices = await Promise.all(
      staff.map(async (st) => {
        const assigned = await staffRepository.getAssignedServices(st.id);
        return {
          ...st,
          assignedServicesCount: assigned.length,
          assignedServiceIds: assigned.map((a) => a.service_id),
        };
      })
    );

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

      if (Array.isArray(serviceIds)) {
        for (const sId of serviceIds) {
          await staffRepository.assignService(staffId, sId);
        }
      } else if (serviceId) {
        await staffRepository.assignService(
          staffId,
          serviceId,
          customPrice,
          customDuration,
          isPrimary
        );
      }

      res.status(200).json({
        success: true,
        message: 'خدمات پرسنل با موفقیت اختصاص داده شد.',
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'STAFF_SERVICES_ASSIGN_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);
