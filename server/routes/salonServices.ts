import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { requireSalonPermission } from '../middleware/auth.ts';
import { serviceRepository } from '../repositories/serviceRepository.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { extractClientIp } from '../services/auth/sessionService.ts';

// Mounted beneath salonRouter; tenant params and parent CSRF/membership gates are inherited.
export const salonServicesRouter = express.Router({ mergeParams: true });

const MAX_SERVICE_NAME_LENGTH = 128;
const MAX_SERVICE_CATEGORY_LENGTH = 64;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseSafeInteger(value: unknown, minimum: number): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= minimum ? value : null;
  }
  if (typeof value !== 'string' || value.trim() === '' || !/^-?\\d+$/.test(value.trim())) {
    return null;
  }
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed >= minimum ? parsed : null;
}

function isValidText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;
}

function sendInvalidServiceData(res: Response): void {
  res.status(400).json({
    error: 'INVALID_SERVICE_DATA',
    message: 'نام، دسته‌بندی یا سایر اطلاعات متنی خدمت معتبر نیست.',
  });
}

function sendInvalidServiceConstraints(res: Response): void {
  res.status(400).json({
    error: 'INVALID_SERVICE_CONSTRAINTS',
    message: 'قیمت باید عدد صحیح صفر یا بیشتر و مدت زمان باید عدد صحیح بزرگ‌تر از صفر باشد.',
  });
}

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
    if (!isRecord(req.body)) {
      sendInvalidServiceData(res);
      return;
    }

    const { name, category, categoryLabel, price, durationMinutes, description, isActive } = req.body;
    const normalizedName = typeof name === 'string' ? name.trim() : '';
    const normalizedCategory = typeof category === 'string' ? category.trim() : '';
    const normalizedCategoryLabel = categoryLabel === undefined
      ? normalizedName.slice(0, MAX_SERVICE_CATEGORY_LENGTH)
      : typeof categoryLabel === 'string' ? categoryLabel.trim() : '';
    const parsedPrice = parseSafeInteger(price, 0);
    const parsedDuration = durationMinutes === undefined ? 60 : parseSafeInteger(durationMinutes, 1);

    if (
      !isValidText(normalizedName, MAX_SERVICE_NAME_LENGTH) ||
      !isValidText(normalizedCategory, MAX_SERVICE_CATEGORY_LENGTH) ||
      !isValidText(normalizedCategoryLabel, MAX_SERVICE_CATEGORY_LENGTH) ||
      (description !== undefined && description !== null && typeof description !== 'string') ||
      (isActive !== undefined && typeof isActive !== 'boolean')
    ) {
      sendInvalidServiceData(res);
      return;
    }

    if (parsedPrice === null || parsedDuration === null) {
      sendInvalidServiceConstraints(res);
      return;
    }

    try {
      const serviceId = `srv-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const created = await serviceRepository.create({
        id: serviceId,
        salonId,
        name: normalizedName,
        category: normalizedCategory,
        categoryLabel: normalizedCategoryLabel,
        price: parsedPrice,
        durationMinutes: parsedDuration,
        description: typeof description === 'string' && description.trim() ? description.trim() : null,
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

    try {
      const existing = await serviceRepository.findById(serviceId);
      if (!existing || existing.salon_id !== salonId) {
        res.status(404).json({
          error: 'SERVICE_NOT_FOUND',
          message: 'خدمت مورد نظر در این سالن یافت نشد.',
        });
        return;
      }

      if (!isRecord(req.body)) {
        sendInvalidServiceData(res);
        return;
      }

      const body = req.body;
      const updates: {
        name?: string;
        category?: string;
        categoryLabel?: string;
        price?: number;
        durationMinutes?: number;
        description?: string | null;
        isActive?: boolean;
      } = {};

      if ('name' in body) {
        if (!isValidText(body.name, MAX_SERVICE_NAME_LENGTH)) {
          sendInvalidServiceData(res);
          return;
        }
        updates.name = body.name.trim();
      }
      if ('category' in body) {
        if (!isValidText(body.category, MAX_SERVICE_CATEGORY_LENGTH)) {
          sendInvalidServiceData(res);
          return;
        }
        updates.category = body.category.trim();
      }
      if ('categoryLabel' in body) {
        if (!isValidText(body.categoryLabel, MAX_SERVICE_CATEGORY_LENGTH)) {
          sendInvalidServiceData(res);
          return;
        }
        updates.categoryLabel = body.categoryLabel.trim();
      }
      if ('price' in body) {
        const parsedPrice = parseSafeInteger(body.price, 0);
        if (parsedPrice === null) {
          sendInvalidServiceConstraints(res);
          return;
        }
        updates.price = parsedPrice;
      }
      if ('durationMinutes' in body) {
        const parsedDuration = parseSafeInteger(body.durationMinutes, 1);
        if (parsedDuration === null) {
          sendInvalidServiceConstraints(res);
          return;
        }
        updates.durationMinutes = parsedDuration;
      }
      if ('description' in body) {
        if (body.description !== null && typeof body.description !== 'string') {
          sendInvalidServiceData(res);
          return;
        }
        updates.description = typeof body.description === 'string' && body.description.trim()
          ? body.description.trim()
          : null;
      }
      if ('isActive' in body) {
        if (typeof body.isActive !== 'boolean') {
          sendInvalidServiceData(res);
          return;
        }
        updates.isActive = body.isActive;
      }

      if (Object.keys(updates).length === 0) {
        sendInvalidServiceData(res);
        return;
      }

      const updated = await serviceRepository.update(serviceId, updates);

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
