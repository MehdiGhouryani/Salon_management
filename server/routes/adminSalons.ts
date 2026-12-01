import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { withTransaction } from '../db/pool.ts';
import { rateLimit } from '../middleware/rateLimit.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { salonRepository } from '../repositories/salonRepository.ts';
import { appointmentRepository } from '../repositories/appointmentRepository.ts';
import { staffRepository } from '../repositories/staffRepository.ts';

// Mounted beneath adminRouter, so the parent session and super-admin gates apply.
export const adminSalonsRouter = express.Router();

/**
 * GET /api/admin/salons
 * Search and filter salons list for Super Admin panel.
 * Each row carries REAL operational aggregates (Phase 18) computed from the
 * appointments/staff tables — the console never receives fabricated numbers:
 *  - monthlyRevenue: collected in-person revenue for completed appointments
 *    with payment_status = paid_in_person in the current Asia/Tehran month
 *  - totalAppointments: all appointment rows for the salon
 *  - activeStaffCount: staff rows with is_active = TRUE
 */
adminSalonsRouter.get('/salons', async (req: Request, res: Response) => {
  const limit = parseInt(String(req.query.limit || '50'), 10);
  const offset = parseInt(String(req.query.offset || '0'), 10);
  const status = req.query.status as any;
  const search = req.query.search as string;

  try {
    const filter = {
      status: status !== 'all' ? status : undefined,
      search: search?.trim() || undefined,
      limit,
      offset,
    };
    const salons = await salonRepository.findAll(filter);
    const total = await salonRepository.count(filter);

    // Real per-salon aggregates for the returned page (missing entry = zero).
    const salonIds = salons.map((s) => s.id);
    const [bookingAggregates, staffCounts] = await Promise.all([
      appointmentRepository.getSalonBookingAggregates(salonIds),
      staffRepository.getActiveStaffCounts(salonIds),
    ]);
    const withAggregates = salons.map((s) => ({
      ...s,
      monthlyRevenue: bookingAggregates.get(s.id)?.monthlyRevenue ?? 0,
      totalAppointments: bookingAggregates.get(s.id)?.totalAppointments ?? 0,
      activeStaffCount: staffCounts.get(s.id) ?? 0,
    }));

    res.status(200).json({
      success: true,
      total,
      limit,
      offset,
      salons: withAggregates,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'SALON_FETCH_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * PUT /api/admin/salons/:id/status
 * Approve, suspend, or reject salon with compulsory reason & audit log
 */
adminSalonsRouter.put('/salons/:id/status',
  rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 20,
    keyFor: (req) => String(req.user?.id || req.ip || 'unknown'),
  }),
  async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status, reason } = req.body;

  if (!['active', 'pending', 'suspended', 'rejected', 'trial'].includes(status)) {
    return res.status(400).json({
      error: 'INVALID_STATUS',
      message: 'وضعیت ارسالی نامعتبر است.',
    });
  }

  if (!reason || typeof reason !== 'string' || reason.trim().length < 3) {
    return res.status(400).json({
      error: 'REASON_REQUIRED',
      message: 'ثبت علت برای تغییر وضعیت سالن الزامی است (حداقل ۳ کاراکتر).',
    });
  }

  try {
    const salon = await salonRepository.findById(id);
    if (!salon) {
      return res.status(404).json({
        error: 'SALON_NOT_FOUND',
        message: 'سالن مورد نظر یافت نشد.',
      });
    }

    const oldStatus = salon.status;
    // Transactional mutation (Phase 06): the status change and its mandatory
    // audit log commit or roll back together — an unlogged mutation is never
    // reported as successful.
    const updatedSalon = await withTransaction(async (txClient) => {
      const updated = await salonRepository.update(id, { status: status as any, ...(status === 'active' ? { verifiedBadge: true } : {}) }, txClient);

      await auditLogRepository.create({
        actor: req.user?.phone || 'super_admin',
        actorRole: 'super_admin',
        action: 'SALON_STATUS_CHANGE',
        target: `salon:${id}:${salon.name}`,
        ipAddress: req.ip || '127.0.0.1',
        userAgent: req.headers['user-agent'] || 'Platform Admin',
        severity: status === 'suspended' || status === 'rejected' ? 'critical' : 'info',
        category: 'business',
        details: {
          salonId: id,
          salonName: salon.name,
          oldStatus,
          newStatus: status,
          reason: reason.trim(),
        },
      }, txClient);

      return updated;
    });

    res.status(200).json({
      success: true,
      message: `وضعیت سالن با موفقیت به ${status} تغییر یافت.`,
      salon: updatedSalon,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'SALON_STATUS_UPDATE_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});
