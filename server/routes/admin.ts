import express from 'express';
import { arch, freemem, loadavg, platform, totalmem, uptime as systemUptime } from 'node:os';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import type { Request, Response } from 'express';
import { authenticateSession, requireAuth, requirePlatformRole } from '../middleware/auth.ts';
import { checkDbHealth } from '../db/pool.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { salonRepository } from '../repositories/salonRepository.ts';
import { userRepository } from '../repositories/userRepository.ts';
import { appointmentRepository } from '../repositories/appointmentRepository.ts';
import { staffRepository } from '../repositories/staffRepository.ts';
import { subscriptionRepository } from '../repositories/subscriptionRepository.ts';
import { isDatabaseConfigured } from '../db/pool.ts';
import { adminSalonsRouter } from './adminSalons.ts';
import { adminUsersRouter } from './adminUsers.ts';
import { adminSupportRouter } from './adminSupport.ts';
import { adminIntegrationsRouter } from './adminIntegrations.ts';
import {
  getIntegrationRuntime,
  type ZarinpalIntegrationSettings,
} from '../services/integrations/integrationSettingsService.ts';

export const adminRouter = express.Router();

// Strict platform super-admin role gate for all admin routes
adminRouter.use(authenticateSession);
adminRouter.use(requireAuth);
adminRouter.use(requirePlatformRole('super_admin'));

// Domain routers inherit the same protected parent middleware.
adminRouter.use(adminSalonsRouter);
adminRouter.use(adminUsersRouter);
adminRouter.use(adminSupportRouter);
adminRouter.use(adminIntegrationsRouter);

/**
 * GET /api/admin/stats
 * Platform governance aggregate overview with real database stats
 */
adminRouter.get('/stats', async (_req: Request, res: Response) => {
  try {
    const [
      salonsCount,
      activeSalonsCount,
      pendingSalonsCount,
      suspendedSalonsCount,
      totalUsersCount,
      totalAppointmentsCount,
      monthlyRevenue,
      activeStaffCount,
    ] = await Promise.all([
      salonRepository.count(),
      salonRepository.count({ status: 'active' }),
      salonRepository.count({ status: 'pending' }),
      salonRepository.count({ status: 'suspended' }),
      userRepository.count(),
      appointmentRepository.countAll(),
      appointmentRepository.getPlatformMonthlyRevenue(),
      staffRepository.countActiveAll(),
    ]);

    res.status(200).json({
      success: true,
      platform: {
        totalSalons: salonsCount,
        activeSalons: activeSalonsCount,
        pendingSalons: pendingSalonsCount,
        suspendedSalons: suspendedSalonsCount,
        totalUsers: totalUsersCount,
        totalAppointments: totalAppointmentsCount,
        monthlyRevenue,
        activeStaffCount,
      },
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'ADMIN_STATS_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * GET /api/admin/operations/metrics
 * Real process, host-memory and database-readiness metrics. No secrets or
 * infrastructure internals are returned to the browser.
 */
adminRouter.get('/operations/metrics', async (_req: Request, res: Response): Promise<void> => {
  try {
    const [database, memory] = await Promise.all([
      checkDbHealth(),
      Promise.resolve(process.memoryUsage()),
    ]);

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      checkedAt: new Date().toISOString(),
      process: {
        uptimeSeconds: Math.floor(process.uptime()),
        nodeVersion: process.version,
        memoryBytes: {
          rss: memory.rss,
          heapUsed: memory.heapUsed,
          heapTotal: memory.heapTotal,
          external: memory.external,
        },
      },
      system: {
        platform: platform(),
        architecture: arch(),
        uptimeSeconds: Math.floor(systemUptime()),
        memoryBytes: {
          total: totalmem(),
          free: freemem(),
        },
        loadAverage: loadavg(),
      },
      database: {
        status: !database.isConfigured
          ? 'not_configured'
          : database.isHealthy
            ? 'connected'
            : 'unreachable',
        latencyMs: database.latencyMs ?? null,
      },
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'ADMIN_OPERATIONS_METRICS_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * GET /api/admin/audit-logs
 * Authorized audit logs retrieval for platform administrators
 */
adminRouter.get('/audit-logs', async (req: Request, res: Response) => {
  const limit = parseInt(String(req.query.limit || '50'), 10);
  const offset = parseInt(String(req.query.offset || '0'), 10);
  const severity = req.query.severity as any;
  const category = req.query.category as any;
  const search = req.query.search as string;

  try {
    const logs = await auditLogRepository.findAll({
      limit,
      offset,
      severity: severity !== 'all' ? severity : undefined,
      category: category !== 'all' ? category : undefined,
      search: search?.trim() || undefined,
    });
    const total = await auditLogRepository.count({
      severity: severity !== 'all' ? severity : undefined,
      category: category !== 'all' ? category : undefined,
      search: search?.trim() || undefined,
    });

    res.status(200).json({
      success: true,
      total,
      limit,
      offset,
      logs,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'AUDIT_LOG_FETCH_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});




/** Real subscription, revenue and gateway state for the platform finance console. */
adminRouter.get('/subscriptions/overview', async (req: Request, res: Response): Promise<void> => {
  if (!isDatabaseConfigured()) {
    res.status(503).json({
      error: 'SUBSCRIPTION_DATABASE_UNAVAILABLE',
      message: 'برای نمایش گزارش مالی واقعی، اتصال PostgreSQL لازم است.',
    });
    return;
  }

  const limit = Number.parseInt(String(req.query.limit || '20'), 10);
  const offset = Number.parseInt(String(req.query.offset || '0'), 10);
  try {
    const [overview, zarinpal] = await Promise.all([
      subscriptionRepository.getAdminOverview(
        Number.isSafeInteger(limit) ? Math.min(100, Math.max(1, limit)) : 20,
        Number.isSafeInteger(offset) ? Math.max(0, Math.min(1_000_000, offset)) : 0
      ),
      getIntegrationRuntime<ZarinpalIntegrationSettings>('zarinpal'),
    ]);
    res.status(200).json({
      success: true,
      ...overview,
      paymentEnabled: zarinpal.enabled,
      paymentSandbox: Boolean(zarinpal.settings.sandbox),
      availableGateway: 'zarinpal',
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'SUBSCRIPTION_OVERVIEW_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});


