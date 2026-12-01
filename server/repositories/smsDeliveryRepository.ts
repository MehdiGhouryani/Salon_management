import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { isDatabaseConfigured, query } from '../db/pool.ts';

export type SmsDeliveryPurpose = 'login' | 'booking_verification' | 'admin_step_up';
export type SmsDeliveryStatus = 'pending' | 'accepted' | 'failed';

export interface SmsDeliveryAttemptInput { provider: string; purpose: SmsDeliveryPurpose; maskedPhone: string; }
export interface SmsDeliveryOverview { total: number; accepted: number; failed: number; pending: number; periodDays: 30; }
interface InMemorySmsDeliveryAttempt extends SmsDeliveryAttemptInput {
  id: string; status: SmsDeliveryStatus; providerMessageId: string | null; errorCode: string | null; createdAt: Date; completedAt: Date | null;
}

const inMemoryAttempts = new Map<string, InMemorySmsDeliveryAttempt>();
const MAX_IN_MEMORY_ATTEMPTS = 5000;

function normalizeErrorCode(errorCode?: string): string {
  return errorCode && /^[A-Z0-9_]{1,64}$/.test(errorCode) ? errorCode : 'SMS_DELIVERY_FAILED';
}

export const smsDeliveryRepository = {
  /** Creates a pending record before the external provider call starts. */
  async createAttempt(input: SmsDeliveryAttemptInput, client?: PoolClient): Promise<string> {
    const id = crypto.randomUUID();
    const provider = String(input.provider || 'Unknown').trim().slice(0, 64) || 'Unknown';
    const maskedPhone = /^[0-9+*]{3,20}$/.test(input.maskedPhone) ? input.maskedPhone : '***';
    if (isDatabaseConfigured()) {
      await query(
        `INSERT INTO sms_delivery_attempts (id, provider, purpose, masked_phone, status) VALUES ($1, $2, $3, $4, 'pending')`,
        [id, provider, input.purpose, maskedPhone], client
      );
      return id;
    }
    inMemoryAttempts.set(id, {
      id, provider, purpose: input.purpose, maskedPhone, status: 'pending',
      providerMessageId: null, errorCode: null, createdAt: new Date(), completedAt: null,
    });
    while (inMemoryAttempts.size > MAX_IN_MEMORY_ATTEMPTS) {
      const oldestId = inMemoryAttempts.keys().next().value;
      if (!oldestId) break;
      inMemoryAttempts.delete(oldestId);
    }
    return id;
  },

  /** Records whether the provider accepted or rejected the synchronous request. */
  async completeAttempt(id: string, result: { success: boolean; messageId?: string; errorCode?: string }, client?: PoolClient): Promise<void> {
    const status: Exclude<SmsDeliveryStatus, 'pending'> = result.success ? 'accepted' : 'failed';
    const providerMessageId = result.success && result.messageId ? String(result.messageId).trim().slice(0, 128) || null : null;
    const errorCode = result.success ? null : normalizeErrorCode(result.errorCode);
    if (isDatabaseConfigured()) {
      const updated = await query(
        `UPDATE sms_delivery_attempts SET status = $2, provider_message_id = $3, error_code = $4, completed_at = NOW() WHERE id = $1 AND status = 'pending' RETURNING id`,
        [id, status, providerMessageId, errorCode], client
      );
      if (updated.rowCount !== 1) throw new Error('SMS delivery attempt was missing or already completed.');
      return;
    }
    const attempt = inMemoryAttempts.get(id);
    if (!attempt || attempt.status !== 'pending') throw new Error('SMS delivery attempt was missing or already completed.');
    attempt.status = status;
    attempt.providerMessageId = providerMessageId;
    attempt.errorCode = errorCode;
    attempt.completedAt = new Date();
  },

  /** Last 30 days, aggregated without returning phone numbers or message details. */
  async getPlatformOverview(client?: PoolClient): Promise<SmsDeliveryOverview> {
    if (isDatabaseConfigured()) {
      const result = await query<{ total: string; accepted: string; failed: string; pending: string }>(
        `SELECT COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE status = 'accepted')::text AS accepted,
                COUNT(*) FILTER (WHERE status = 'failed')::text AS failed,
                COUNT(*) FILTER (WHERE status = 'pending')::text AS pending
         FROM sms_delivery_attempts WHERE created_at >= NOW() - INTERVAL '30 days'`,
        [], client
      );
      const row = result.rows[0];
      return {
        total: Number.parseInt(row?.total || '0', 10),
        accepted: Number.parseInt(row?.accepted || '0', 10),
        failed: Number.parseInt(row?.failed || '0', 10),
        pending: Number.parseInt(row?.pending || '0', 10),
        periodDays: 30,
      };
    }
    const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const attempts = [...inMemoryAttempts.values()].filter((attempt) => attempt.createdAt.getTime() >= since);
    return {
      total: attempts.length,
      accepted: attempts.filter((attempt) => attempt.status === 'accepted').length,
      failed: attempts.filter((attempt) => attempt.status === 'failed').length,
      pending: attempts.filter((attempt) => attempt.status === 'pending').length,
      periodDays: 30,
    };
  },

  /** Test-only reset for the in-memory adapter. */
  clearInMemory(): void { inMemoryAttempts.clear(); },
};