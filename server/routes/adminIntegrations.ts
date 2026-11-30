import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { isDatabaseConfigured, withTransaction } from '../db/pool.ts';
import { rateLimit } from '../middleware/rateLimit.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import {
  getIntegrationStatuses,
  IntegrationSettingsError,
  saveIntegrationSettings,
  type IntegrationKey,
} from '../services/integrations/integrationSettingsService.ts';

// Mounted beneath adminRouter, so the parent session and super-admin gates apply.
export const adminIntegrationsRouter = express.Router();

/** Integration credentials are only ever handled server-side; responses contain status flags only. */
adminIntegrationsRouter.get('/integrations', async (_req: Request, res: Response): Promise<void> => {
  if (!isDatabaseConfigured()) {
    res.status(503).json({
      error: 'INTEGRATION_DATABASE_UNAVAILABLE',
      message: 'برای ذخیره و مدیریت امن کلیدهای اتصال، پایگاه‌داده عملیاتی لازم است.',
    });
    return;
  }

  try {
    const integrations = await getIntegrationStatuses();
    res.status(200).json({ success: true, integrations });
  } catch (err: any) {
    res.status(500).json({
      error: 'INTEGRATION_SETTINGS_FETCH_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

adminIntegrationsRouter.put(
  '/integrations/:key',
  rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 10,
    keyFor: (req) => String(req.user?.id || req.ip || 'unknown'),
    code: 'INTEGRATION_SETTINGS_RATE_LIMIT',
  }),
  async (req: Request, res: Response): Promise<void> => {
    const key = String(req.params.key || '') as IntegrationKey;
    if (!['kavenegar', 'zarinpal'].includes(key)) {
      res.status(404).json({ error: 'INTEGRATION_NOT_SUPPORTED', message: 'این سرویس هنوز در سامانه پیاده‌سازی نشده است.' });
      return;
    }

    if (!isDatabaseConfigured()) {
      res.status(503).json({
        error: 'INTEGRATION_DATABASE_UNAVAILABLE',
        message: 'برای ذخیره امن کلیدهای اتصال، پایگاه‌داده عملیاتی لازم است.',
      });
      return;
    }

    try {
      const integration = await withTransaction(async (client) => {
        const updated = await saveIntegrationSettings(key, req.body, req.user!.id, client);
        await auditLogRepository.create({
          actor: req.user!.full_name,
          actorRole: req.user!.platform_role,
          action: 'PLATFORM_INTEGRATION_UPDATED',
          target: 'integration:' + key,
          ipAddress: req.ip || '127.0.0.1',
          userAgent: String(req.headers['user-agent'] || 'Unknown'),
          severity: 'warning',
          category: 'system',
          details: {
            integration: key,
            enabled: updated.enabled,
            configured: updated.configured,
          },
        }, client);
        return updated;
      });

      res.status(200).json({
        success: true,
        message: 'تنظیمات اتصال با موفقیت ذخیره شد.',
        integration,
      });
    } catch (err: any) {
      if (err instanceof IntegrationSettingsError) {
        res.status(err.statusCode).json({ error: err.code, message: err.message });
        return;
      }
      res.status(500).json({
        error: 'INTEGRATION_SETTINGS_SAVE_ERROR',
        message: safeInternalErrorMessage(err),
      });
    }
  }
);
