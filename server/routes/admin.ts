import express from 'express';
import { arch, freemem, loadavg, platform, totalmem, uptime as systemUptime } from 'node:os';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import type { Request, Response } from 'express';
import { authenticateSession, requireAuth, requirePlatformRole } from '../middleware/auth.ts';
import { checkDbHealth } from '../db/pool.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { salonRepository } from '../repositories/salonRepository.ts';
import { userRepository } from '../repositories/userRepository.ts';
import { appointmentRepository, type PlatformDashboardRange } from '../repositories/appointmentRepository.ts';
import { staffRepository } from '../repositories/staffRepository.ts';
import { subscriptionRepository } from '../repositories/subscriptionRepository.ts';
import { supportTicketRepository } from '../repositories/supportTicketRepository.ts';
import { smsDeliveryRepository } from '../repositories/smsDeliveryRepository.ts';
import { isDatabaseConfigured } from '../db/pool.ts';
import { adminSalonsRouter } from './adminSalons.ts';
import { adminUsersRouter } from './adminUsers.ts';
import { adminSupportRouter } from './adminSupport.ts';
import { adminIntegrationsRouter } from './adminIntegrations.ts';
import { adminSmsRouter } from './adminSms.ts';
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
adminRouter.use(adminSmsRouter);

/** GET /api/admin/dashboard?range=7d|30d|12m — real, demo-excluded overview data. */
adminRouter.get('/dashboard', async (req: Request, res: Response): Promise<void> => {
  const requestedRange = String(req.query.range || '30d');
  if (!['7d', '30d', '12m'].includes(requestedRange)) {
    res.status(400).json({ error: 'INVALID_DASHBOARD_RANGE', message: 'بازه زمانی گزارش معتبر نیست.' });
    return;
  }
  try {
    const range = requestedRange as PlatformDashboardRange;
    const [salonCounts, totalUsers, activeStaffCount, appointments, pendingSalons, supportTicketCounts, smsDelivery] = await Promise.all([
      salonRepository.getPlatformStatusCounts(),
      userRepository.count(),
      staffRepository.countActiveAll(),
      appointmentRepository.getPlatformDashboardMetrics(range),
      salonRepository.findAll({ status: 'pending', limit: 5, offset: 0 }),
      supportTicketRepository.getPlatformStatusCounts(),
      smsDeliveryRepository.getPlatformOverview(),
    ]);
    const pendingSalonIds = pendingSalons.map((salon) => salon.id);
    const [bookingAggregates, staffCounts] = await Promise.all([
      appointmentRepository.getSalonBookingAggregates(pendingSalonIds),
      staffRepository.getActiveStaffCounts(pendingSalonIds),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      success: true,
      platform: {
        totalSalons: salonCounts.total, activeSalons: salonCounts.active,
        pendingSalons: salonCounts.pending, suspendedSalons: salonCounts.suspended,
        trialSalons: salonCounts.trial, totalUsers, activeStaffCount,
      },
      appointments: appointments.summary,
      supportTickets: supportTicketCounts,
      smsDelivery,
      trend: {
        range: appointments.range, granularity: appointments.granularity,
        startDate: appointments.startDate, endDate: appointments.endDate, items: appointments.series,
      },
      pendingQueue: {
        total: salonCounts.pending,
        items: pendingSalons.map((salon) => ({
          id: salon.id, name: salon.name, slug: salon.slug, category: salon.category,
          ownerName: salon.owner_name, phone: salon.phone, email: salon.email || '',
          province: salon.province, city: salon.city, address: salon.address,
          status: salon.status, plan: salon.plan,
          planExpiry: salon.plan_expiry instanceof Date ? salon.plan_expiry.toISOString() : String(salon.plan_expiry),
          verifiedBadge: salon.verified_badge,
          registeredAt: salon.created_at instanceof Date ? salon.created_at.toISOString() : String(salon.created_at),
          monthlyRevenue: bookingAggregates.get(salon.id)?.monthlyRevenue ?? 0,
          totalAppointments: bookingAggregates.get(salon.id)?.totalAppointments ?? 0,
          activeStaffCount: staffCounts.get(salon.id) ?? 0, servicesCount: 0,
        })),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: 'ADMIN_DASHBOARD_ERROR', message: safeInternalErrorMessage(err) });
  }
});


/**
 * GET /api/admin/stats
 * Platform governance aggregate overview with real database stats
 */
adminRouter.get('/stats', async (_req: Request, res: Response) => {
  try {
    const [salons, totalUsers, appointments, activeStaffCount] = await Promise.all([
      salonRepository.getPlatformStatusCounts(),
      userRepository.count(),
      appointmentRepository.getPlatformDashboardMetrics('30d'),
      staffRepository.countActiveAll(),
    ]);

    res.status(200).json({
      success: true,
      platform: {
        totalSalons: salons.total,
        activeSalons: salons.active,
        pendingSalons: salons.pending,
        suspendedSalons: salons.suspended,
        totalUsers,
        totalAppointments: appointments.summary.totalAppointments,
        monthlyRevenue: appointments.summary.collectedRevenueThisMonth,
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


