import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { requireSalonPermission } from '../middleware/auth.ts';
import { serviceRepository } from '../repositories/serviceRepository.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { extractClientIp } from '../services/auth/sessionService.ts';

// Mounted beneath salonRouter; tenant params and parent CSRF/membership gates are inherited.
export const salonServicesRouter = express.Router({ mergeParams: true });

/**
 * GET /api/salon/:salonId/services
 * Lists salon services (active and inactive)
 */
salonServicesRouter.get('/services', async (req: Request, res: Response): Promise<void> => {
  const salonId = String(req.params.salonId);
  const includeInactive = req.query.includeInactive === 'true';

  try {
    const services = await serviceRepository.findBySalonId(salonId, !includeInactive);
    res.status(200).json({
      success: true,
      count: services.length,
      services,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'SERVICES_FETCH_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * POST /api/salon/:salonId/services
 * Creates new service in the salon catalog
 */
salonServicesRouter.post(
  '/services',
  requireSalonPermission('manage_services'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const { name, category, categoryLabel, price, durationMinutes, description, isActive } = req.body || {};

    if (!name || price === undefined || !category) {
      res.status(400).json({
        error: 'INVALID_SERVICE_DATA',
        message: 'نام خدمت، دسته‌بندی و قیمت الزامی هستند.',
      });
      return;
    }

    if (Number(price) < 0 || (durationMinutes && Number(durationMinutes) <= 0)) {
      res.status(400).json({
        error: 'INVALID_SERVICE_CONSTRAINTS',
        message: 'قیمت و مدت زمان خدمت باید مقادیر مثبت باشند.',
      });
      return;
    }

    try {
      const serviceId = `srv-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const created = await serviceRepository.create({
        id: serviceId,
        salonId,
        name: String(name).trim(),
        category: String(category).trim(),
        categoryLabel: categoryLabel ? String(categoryLabel).trim() : String(name).trim(),
        price: Number(price),
        durationMinutes: durationMinutes ? Number(durationMinutes) : 60,
        description: description ? String(description).trim() : null,
        isActive: isActive !== false,
      });

      await auditLogRepository.create({
        actor: req.user?.full_name || 'مدیر سالن',
        actorRole: req.user?.platform_role || 'salon_manager',
        action: `افزودن خدمت جدید: ${name}`,
        target: `Service:${serviceId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'info',
        category: 'business',
        details: { salonId, serviceId, name, price },
      }).catch(() => {});

      res.status(201).json({
        success: true,
        message: 'خدمت جدید با موفقیت ثبت شد.',
        service: created,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'SERVICE_CREATE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);

/**
 * PATCH /api/salon/:salonId/services/:serviceId
 * Edits existing service
 */
salonServicesRouter.patch(
  '/services/:serviceId',
  requireSalonPermission('manage_services'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const serviceId = String(req.params.serviceId);
    const { name, category, categoryLabel, price, durationMinutes, description, isActive } = req.body || {};

    try {
      const existing = await serviceRepository.findById(serviceId);
      if (!existing || existing.salon_id !== salonId) {
        res.status(404).json({
          error: 'SERVICE_NOT_FOUND',
          message: 'خدمت مورد نظر در این سالن یافت نشد.',
        });
        return;
      }

      const updated = await serviceRepository.update(serviceId, {
        name,
        category,
        categoryLabel,
        price: price !== undefined ? Number(price) : undefined,
        durationMinutes: durationMinutes !== undefined ? Number(durationMinutes) : undefined,
        description,
        isActive,
      });

      await auditLogRepository.create({
        actor: req.user?.full_name || 'مدیر سالن',
        actorRole: req.user?.platform_role || 'salon_manager',
        action: `ویرایش خدمت: ${existing.name}`,
        target: `Service:${serviceId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'info',
        category: 'business',
        details: { salonId, serviceId, updatedFields: Object.keys(req.body || {}) },
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'خدمت با موفقیت ویرایش شد.',
        service: updated,
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'SERVICE_UPDATE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);

/**
 * DELETE /api/salon/:salonId/services/:serviceId
 * Deactivates or removes a service
 */
salonServicesRouter.delete(
  '/services/:serviceId',
  requireSalonPermission('manage_services'),
  async (req: Request, res: Response): Promise<void> => {
    const salonId = String(req.params.salonId);
    const serviceId = String(req.params.serviceId);

    try {
      const existing = await serviceRepository.findById(serviceId);
      if (!existing || existing.salon_id !== salonId) {
        res.status(404).json({
          error: 'SERVICE_NOT_FOUND',
          message: 'خدمت مورد نظر یافت نشد.',
        });
        return;
      }

      await serviceRepository.delete(serviceId);

      await auditLogRepository.create({
        actor: req.user?.full_name || 'مدیر سالن',
        actorRole: req.user?.platform_role || 'salon_manager',
        action: `غیرفعال‌سازی خدمت: ${existing.name}`,
        target: `Service:${serviceId}`,
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
        severity: 'warning',
        category: 'business',
        details: { salonId, serviceId, name: existing.name },
      }).catch(() => {});

      res.status(200).json({
        success: true,
        message: 'خدمت با موفقیت غیرفعال شد.',
      });
    } catch (err: any) {
      res.status(500).json({
        error: 'SERVICE_DELETE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);
