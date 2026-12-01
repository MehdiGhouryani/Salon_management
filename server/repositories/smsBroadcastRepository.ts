import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { config } from '../config.ts';
import { isDatabaseConfigured, query } from '../db/pool.ts';
import { normalizeIranianPhone } from '../utils/phone.ts';
import { maskPhone } from '../services/sms/kavenegarProvider.ts';

export const MAX_SMS_BROADCAST_RECIPIENTS = 500;
export const SMS_BROADCAST_BATCH_SIZE = 10;
export const SMS_BROADCAST_MAX_ATTEMPTS = 3;
export type SmsBroadcastRecipientStatus = 'queued' | 'sending' | 'accepted' | 'failed' | 'unknown' | 'cancelled';
export interface SmsBroadcastAudience { activeSalons: number; eligibleRecipients: number; invalidPhones: number; maxRecipients: number; }
export interface SmsBroadcastCampaign {
  id: string; messageText: string; status: string; totalRecipients: number;
  queuedCount: number; sendingCount: number; acceptedCount: number;
  failedCount: number; unknownCount: number; cancelledCount: number;
  createdAt: Date; updatedAt: Date; completedAt: Date | null;
}
export interface ClaimedSmsRecipient { id: string; salonId: string | null; salonName: string; maskedPhone: string; phoneHash: string; attemptCount: number; messageText: string; }

export class SmsBroadcastError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'SmsBroadcastError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function hashSmsRecipientPhone(phone: string): string {
  return crypto.createHmac('sha256', config.auth.sessionSecret).update('nobatara:sms-broadcast:' + phone).digest('hex');
}
function requireDatabase(): void {
  if (!isDatabaseConfigured()) throw new SmsBroadcastError('SMS_QUEUE_DATABASE_UNAVAILABLE', 'صف ارسال پیامک به PostgreSQL عملیاتی نیاز دارد.', 503);
}
async function findActiveSalonPhones(client?: PoolClient): Promise<Array<{ id: string; name: string; phone: string }>> {
  const result = await query<{ id: string; name: string; phone: string }>(
    `SELECT id, name, phone FROM salons WHERE status = 'active' AND phone IS NOT NULL AND BTRIM(phone) <> '' ORDER BY created_at ASC, id ASC`, [], client
  );
  return result.rows;
}
async function calculateAudience(client?: PoolClient): Promise<{ audience: SmsBroadcastAudience; recipients: Array<{ id: string; name: string; maskedPhone: string; phoneHash: string }> }> {
  const salons = await findActiveSalonPhones(client);
  const unique = new Map<string, { id: string; name: string; maskedPhone: string; phoneHash: string }>();
  let invalidPhones = 0;
  for (const salon of salons) {
    const normalized = normalizeIranianPhone(salon.phone);
    if (!normalized.isValid) { invalidPhones += 1; continue; }
    const phoneHash = hashSmsRecipientPhone(normalized.national);
    if (!unique.has(phoneHash)) unique.set(phoneHash, { id: salon.id, name: salon.name, maskedPhone: maskPhone(normalized.national), phoneHash });
  }
  const recipients = [...unique.values()];
  return { audience: { activeSalons: salons.length, eligibleRecipients: recipients.length, invalidPhones, maxRecipients: MAX_SMS_BROADCAST_RECIPIENTS }, recipients };
}

export const smsBroadcastRepository = {
  async getAudiencePreview(client?: PoolClient): Promise<SmsBroadcastAudience> {
    requireDatabase();
    return (await calculateAudience(client)).audience;
  },

  async createCampaign(messageText: string, createdByUserId: string | null, client: PoolClient): Promise<SmsBroadcastCampaign> {
    requireDatabase();
    const cleanMessage = String(messageText || '').trim();
    const messageLength = [...cleanMessage].length;
    if (messageLength < 1 || messageLength > 500) throw new SmsBroadcastError('INVALID_SMS_MESSAGE', 'متن پیامک باید بین ۱ تا ۵۰۰ نویسه باشد.');
    const { recipients } = await calculateAudience(client);
    if (recipients.length > MAX_SMS_BROADCAST_RECIPIENTS) {
      throw new SmsBroadcastError('SMS_BROADCAST_RECIPIENT_LIMIT', 'تعداد گیرندگان واجد شرایط از سقف فعلی ' + MAX_SMS_BROADCAST_RECIPIENTS + ' بیشتر است.', 413);
    }
    const created = await query<{ id: string }>(
      `INSERT INTO sms_broadcast_campaigns (created_by_user_id, message_text, total_recipients, status, completed_at)
       VALUES ($1, $2, $3, $4, CASE WHEN $3 = 0 THEN NOW() ELSE NULL END) RETURNING id`,
      [createdByUserId, cleanMessage, recipients.length, recipients.length === 0 ? 'completed' : 'queued'], client
    );
    const campaignId = created.rows[0].id;
    if (recipients.length > 0) {
      await query(
        `INSERT INTO sms_broadcast_recipients (campaign_id, salon_id, salon_name, masked_phone, phone_hash)
         SELECT $1::uuid, r.salon_id, r.salon_name, r.masked_phone, r.phone_hash
         FROM UNNEST($2::varchar[], $3::varchar[], $4::varchar[], $5::varchar[]) AS r(salon_id, salon_name, masked_phone, phone_hash)`,
        [campaignId, recipients.map((r) => r.id), recipients.map((r) => r.name), recipients.map((r) => r.maskedPhone), recipients.map((r) => r.phoneHash)], client
      );
    }
    const campaign = await this.getCampaign(campaignId, client);
    if (!campaign) throw new Error('Created SMS campaign could not be read back.');
    return campaign;
  },

  async listCampaigns(limit = 20, client?: PoolClient): Promise<SmsBroadcastCampaign[]> {
    requireDatabase();
    const safeLimit = Math.min(50, Math.max(1, Math.trunc(limit) || 20));
    const result = await query<SmsBroadcastCampaign>(
      `SELECT c.id, c.message_text AS "messageText", c.status, c.total_recipients AS "totalRecipients",
              COUNT(*) FILTER (WHERE r.status = 'queued')::int AS "queuedCount",
              COUNT(*) FILTER (WHERE r.status = 'sending')::int AS "sendingCount",
              COUNT(*) FILTER (WHERE r.status = 'accepted')::int AS "acceptedCount",
              COUNT(*) FILTER (WHERE r.status = 'failed')::int AS "failedCount",
              COUNT(*) FILTER (WHERE r.status = 'unknown')::int AS "unknownCount",
              COUNT(*) FILTER (WHERE r.status = 'cancelled')::int AS "cancelledCount",
              c.created_at AS "createdAt", c.updated_at AS "updatedAt", c.completed_at AS "completedAt"
       FROM sms_broadcast_campaigns c LEFT JOIN sms_broadcast_recipients r ON r.campaign_id = c.id
       GROUP BY c.id ORDER BY c.created_at DESC LIMIT $1`, [safeLimit], client
    );
    return result.rows;
  },

  async getCampaign(id: string, client?: PoolClient): Promise<SmsBroadcastCampaign | null> {
    requireDatabase();
    const result = await query<SmsBroadcastCampaign>(
      `SELECT c.id, c.message_text AS "messageText", c.status, c.total_recipients AS "totalRecipients",
              COUNT(*) FILTER (WHERE r.status = 'queued')::int AS "queuedCount",
              COUNT(*) FILTER (WHERE r.status = 'sending')::int AS "sendingCount",
              COUNT(*) FILTER (WHERE r.status = 'accepted')::int AS "acceptedCount",
              COUNT(*) FILTER (WHERE r.status = 'failed')::int AS "failedCount",
              COUNT(*) FILTER (WHERE r.status = 'unknown')::int AS "unknownCount",
              COUNT(*) FILTER (WHERE r.status = 'cancelled')::int AS "cancelledCount",
              c.created_at AS "createdAt", c.updated_at AS "updatedAt", c.completed_at AS "completedAt"
       FROM sms_broadcast_campaigns c
       LEFT JOIN sms_broadcast_recipients r ON r.campaign_id = c.id
       WHERE c.id = $1
       GROUP BY c.id`,
      [id], client
    );
    return result.rows[0] || null;
  },

  async getRecipients(campaignId: string, limit = 100, offset = 0, client?: PoolClient) {
    requireDatabase();
    const result = await query(
      `SELECT id, salon_name AS "salonName", masked_phone AS "maskedPhone", status, attempt_count AS "attemptCount",
              provider_message_id AS "providerMessageId", error_code AS "errorCode", updated_at AS "updatedAt"
       FROM sms_broadcast_recipients WHERE campaign_id = $1 ORDER BY created_at ASC, id ASC LIMIT $2 OFFSET $3`,
      [campaignId, Math.min(100, Math.max(1, Math.trunc(limit) || 100)), Math.max(0, Math.trunc(offset) || 0)], client
    );
    return result.rows;
  },

  async claimNextRecipient(campaignId: string): Promise<ClaimedSmsRecipient | null> {
    requireDatabase();
    const result = await query<ClaimedSmsRecipient>(
      `UPDATE sms_broadcast_recipients r SET status = 'sending', attempt_count = attempt_count + 1, updated_at = NOW()
       WHERE r.id = (SELECT id FROM sms_broadcast_recipients WHERE campaign_id = $1 AND status = 'queued'
                    ORDER BY created_at ASC, id ASC FOR UPDATE SKIP LOCKED LIMIT 1)
       RETURNING r.id, r.salon_id AS "salonId", r.salon_name AS "salonName", r.masked_phone AS "maskedPhone",
                 r.phone_hash AS "phoneHash", r.attempt_count AS "attemptCount",
                 (SELECT message_text FROM sms_broadcast_campaigns WHERE id = r.campaign_id) AS "messageText"`,
      [campaignId]
    );
    return result.rows[0] || null;
  },

  async getCurrentSalonContact(salonId: string | null) {
    requireDatabase();
    if (!salonId) return null;
    const result = await query<{ phone: string; status: string }>('SELECT phone, status FROM salons WHERE id = $1 LIMIT 1', [salonId]);
    return result.rows[0] || null;
  },

  async completeRecipient(id: string, status: 'accepted' | 'failed' | 'unknown', result: { messageId?: string; errorCode?: string } = {}): Promise<void> {
    requireDatabase();
    const messageId = result.messageId ? String(result.messageId).slice(0, 128) : null;
    const errorCode = result.errorCode && /^[A-Z0-9_]{1,64}$/.test(result.errorCode) ? result.errorCode : null;
    const updated = await query(
      `UPDATE sms_broadcast_recipients SET status = $2, provider_message_id = $3, error_code = $4, updated_at = NOW()
       WHERE id = $1 AND status = 'sending' RETURNING id`, [id, status, messageId, errorCode]
    );
    if (updated.rowCount !== 1) throw new Error('SMS recipient was missing or no longer in sending state.');
  },

  async markStaleSendingAsUnknown(): Promise<number> {
    requireDatabase();
    const result = await query<{ campaign_id: string }>(
      `UPDATE sms_broadcast_recipients
       SET status = 'unknown', error_code = 'SMS_DISPATCH_INTERRUPTED', updated_at = NOW()
       WHERE status = 'sending' AND updated_at < NOW() - INTERVAL '5 minutes'
       RETURNING campaign_id`
    );
    const campaignIds = [...new Set(result.rows.map((row) => row.campaign_id))];
    await Promise.all(campaignIds.map((campaignId) => this.refreshCampaignStatus(campaignId)));
    return result.rowCount || 0;
  },

  async retryFailed(campaignId: string): Promise<number> {
    requireDatabase();
    const result = await query(
      `UPDATE sms_broadcast_recipients SET status = 'queued', error_code = NULL, updated_at = NOW()
       WHERE campaign_id = $1 AND status = 'failed' AND attempt_count < $2 RETURNING id`,
      [campaignId, SMS_BROADCAST_MAX_ATTEMPTS]
    );
    if (result.rowCount && result.rowCount > 0) {
      await query(`UPDATE sms_broadcast_campaigns SET status = 'queued', completed_at = NULL, updated_at = NOW() WHERE id = $1 AND status <> 'cancelled'`, [campaignId]);
    }
    return result.rowCount || 0;
  },

  async refreshCampaignStatus(campaignId: string): Promise<SmsBroadcastCampaign | null> {
    requireDatabase();
    await query(
      `UPDATE sms_broadcast_campaigns c SET status = CASE
        WHEN c.status = 'cancelled' THEN 'cancelled'
        WHEN EXISTS (SELECT 1 FROM sms_broadcast_recipients r WHERE r.campaign_id = c.id AND r.status IN ('queued', 'sending'))
          THEN CASE WHEN EXISTS (SELECT 1 FROM sms_broadcast_recipients r WHERE r.campaign_id = c.id AND r.status = 'sending') THEN 'processing' ELSE 'queued' END
        WHEN EXISTS (SELECT 1 FROM sms_broadcast_recipients r WHERE r.campaign_id = c.id AND r.status IN ('failed', 'unknown')) THEN 'completed_with_errors'
        ELSE 'completed' END,
        updated_at = NOW(),
        completed_at = CASE WHEN EXISTS (SELECT 1 FROM sms_broadcast_recipients r WHERE r.campaign_id = c.id AND r.status IN ('queued', 'sending')) THEN NULL ELSE COALESCE(c.completed_at, NOW()) END
       WHERE c.id = $1`, [campaignId]
    );
    return this.getCampaign(campaignId);
  },
};