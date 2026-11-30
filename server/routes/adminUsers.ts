import express from 'express';
import type { Request, Response } from 'express';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { withTransaction } from '../db/pool.ts';
import { rateLimit } from '../middleware/rateLimit.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { userRepository } from '../repositories/userRepository.ts';

// Mounted beneath adminRouter, so the parent session and super-admin gates apply.
export const adminUsersRouter = express.Router();

/**
 * GET /api/admin/users
 * Search and list platform users for Super Admin panel
 */
adminUsersRouter.get('/users', async (req: Request, res: Response) => {
  const limit = parseInt(String(req.query.limit || '50'), 10);
  const offset = parseInt(String(req.query.offset || '0'), 10);
  const role = req.query.role as any;
  const status = req.query.status as any;
  const search = req.query.search as string;

  try {
    const filter = {
      role: role !== 'all' ? role : undefined,
      status: status !== 'all' ? status : undefined,
      search: search?.trim() || undefined,
      limit,
      offset,
    };
    const users = await userRepository.findAll(filter);
    const total = await userRepository.count(filter);

    res.status(200).json({
      success: true,
      total,
      limit,
      offset,
      users,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'USERS_FETCH_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * PUT /api/admin/users/:id/status
 * Suspend or activate a platform user with compulsory reason
 */
adminUsersRouter.put('/users/:id/status',
  rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 20,
    keyFor: (req) => String(req.user?.id || req.ip || 'unknown'),
  }),
  async (req: Request, res: Response) => {
  const { id } = req.params;
  const { status, reason } = req.body;

  if (!['active', 'suspended', 'pending'].includes(status)) {
    return res.status(400).json({
      error: 'INVALID_STATUS',
      message: 'وضعیت کاربر نامعتبر است.',
    });
  }

  if (!reason || typeof reason !== 'string' || reason.trim().length < 3) {
    return res.status(400).json({
      error: 'REASON_REQUIRED',
      message: 'ارائه علت برای تغییر وضعیت حساب کاربر الزامی است.',
    });
  }

  try {
    const user = await userRepository.findById(id);
    if (!user) {
      return res.status(404).json({
        error: 'USER_NOT_FOUND',
        message: 'کاربر مورد نظر یافت نشد.',
      });
    }

    // Phase 07: administrators cannot suspend themselves, and the last active
    // super admin can never be suspended.
    if (id === req.user?.id && status === 'suspended') {
      return res.status(400).json({
        error: 'SELF_SUSPENSION_FORBIDDEN',
        message: 'امکان تعلیق حساب کاربری خودتان وجود ندارد.',
      });
    }
    if (user.platform_role === 'super_admin' && status === 'suspended') {
      const activeSuperAdmins = (await userRepository.findAll({ role: 'super_admin', status: 'active' })).length;
      if (activeSuperAdmins <= 1) {
        return res.status(400).json({
          error: 'LAST_SUPER_ADMIN_PROTECTED',
          message: 'حداقل یک مدیر ارشد فعال باید در سامانه باقی بماند.',
        });
      }
    }

    const oldStatus = user.status;
    // Transactional mutation (Phase 06): status change + audit log atomic.
    const updatedUser = await withTransaction(async (txClient) => {
      const updated = await userRepository.update(id, { status }, txClient);

      await auditLogRepository.create({
        actor: req.user?.phone || 'super_admin',
        actorRole: 'super_admin',
        action: 'USER_STATUS_CHANGE',
        target: `user:${id}:${user.phone}`,
        ipAddress: req.ip || '127.0.0.1',
        userAgent: req.headers['user-agent'] || 'Platform Admin',
        severity: status === 'suspended' ? 'critical' : 'info',
        category: 'privilege',
        details: {
          userId: id,
          userPhone: user.phone,
          oldStatus,
          newStatus: status,
          reason: reason.trim(),
        },
      }, txClient);

      return updated;
    });

    res.status(200).json({
      success: true,
      message: 'وضعیت حساب کاربر به‌روزرسانی شد.',
      user: updatedUser,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'USER_STATUS_UPDATE_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});

/**
 * PUT /api/admin/users/:id/role
 * Update user platform role — strictly prevents assigning super_admin via standard API
 */
adminUsersRouter.put('/users/:id/role',
  rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 20,
    keyFor: (req) => String(req.user?.id || req.ip || 'unknown'),
  }),
  async (req: Request, res: Response) => {
  const { id } = req.params;
  const { role } = req.body;

  if (role === 'super_admin') {
    return res.status(403).json({
      error: 'SUPER_ADMIN_ASSIGNMENT_FORBIDDEN',
      message: 'اعطای نقش Super Admin از طریق این مسیر عمومی مجاز نیست و فقط توسط اسکریپت ایمن بپوت‌استرپ امکان‌پذیر است.',
    });
  }

  if (!['user', 'platform_support', 'platform_auditor', 'financial_manager'].includes(role)) {
    return res.status(400).json({
      error: 'INVALID_ROLE',
      message: 'نقش انتخابی نامعتبر است.',
    });
  }

  try {
    const user = await userRepository.findById(id);
    if (!user) {
      return res.status(404).json({
        error: 'USER_NOT_FOUND',
        message: 'کاربر مورد نظر یافت نشد.',
      });
    }

    // Phase 07: administrators cannot change their own role, and the last
    // active super admin can never be demoted.
    if (id === req.user?.id) {
      return res.status(400).json({
        error: 'SELF_ROLE_CHANGE_FORBIDDEN',
        message: 'تغییر نقش کاربری توسط خود کاربر مجاز نیست.',
      });
    }
    if (user.platform_role === 'super_admin' && role !== 'super_admin') {
      const activeSuperAdmins = (await userRepository.findAll({ role: 'super_admin', status: 'active' })).length;
      if (activeSuperAdmins <= 1) {
        return res.status(400).json({
          error: 'LAST_SUPER_ADMIN_PROTECTED',
          message: 'حداقل یک مدیر ارشد فعال باید در سامانه باقی بماند.',
        });
      }
    }

    const oldRole = user.platform_role;
    // Transactional mutation (Phase 06): role change + audit log atomic.
    const updatedUser = await withTransaction(async (txClient) => {
      const updated = await userRepository.update(id, { platformRole: role }, txClient);

      await auditLogRepository.create({
        actor: req.user?.phone || 'super_admin',
        actorRole: 'super_admin',
        action: 'USER_ROLE_CHANGE',
        target: `user:${id}:${user.phone}`,
        ipAddress: req.ip || '127.0.0.1',
        userAgent: req.headers['user-agent'] || 'Platform Admin',
        severity: 'warning',
        category: 'privilege',
        details: {
          userId: id,
          oldRole,
          newRole: role,
        },
      }, txClient);

      return updated;
    });

    res.status(200).json({
      success: true,
      message: 'نقش کاربر به‌روزرسانی شد.',
      user: updatedUser,
    });
  } catch (err: any) {
    res.status(500).json({
      error: 'USER_ROLE_UPDATE_ERROR',
      message: safeInternalErrorMessage(err),
    });
  }
});
