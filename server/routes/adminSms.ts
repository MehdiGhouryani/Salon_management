import express from 'express';
import type { Request, Response } from 'express';
import { isDatabaseConfigured, withTransaction } from '../db/pool.ts';
import { rateLimit } from '../middleware/rateLimit.ts';
import { safeInternalErrorMessage } from '../middleware/errorHandler.ts';
import { auditLogRepository } from '../repositories/auditLogRepository.ts';
import { smsBroadcastRepository, SmsBroadcastError, hashSmsRecipientPhone, SMS_BROADCAST_BATCH_SIZE } from '../repositories/smsBroadcastRepository.ts';
import { getSmsProvider } from '../services/sms/index.ts';
import { normalizeIranianPhone } from '../utils/phone.ts';

export const adminSmsRouter = express.Router();

function requireQueueDatabase(res: Response): boolean {
  if (isDatabaseConfigured()) return true;
  res.status(503).json({ error: 'SMS_QUEUE_DATABASE_UNAVAILABLE', message: 'برای صف واقعی ارسال پیامک، PostgreSQL عملیاتی لازم است.' });
  return false;
}
function handleError(res: Response, err: unknown, fallbackCode: string): void {
  if (err instanceof SmsBroadcastError) { res.status(err.statusCode).json({ error: err.code, message: err.message }); return; }
  res.status(500).json({ error: fallbackCode, message: safeInternalErrorMessage(err) });
}

adminSmsRouter.get('/sms/overview', async (_req: Request, res: Response): Promise<void> => {
  if (!requireQueueDatabase(res)) return;
  try {
    await smsBroadcastRepository.markStaleSendingAsUnknown();
    const [audience, campaigns] = await Promise.all([smsBroadcastRepository.getAudiencePreview(), smsBroadcastRepository.listCampaigns(20)]);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ success: true, audience, campaigns });
  } catch (err) { handleError(res, err, 'SMS_OVERVIEW_ERROR'); }
});

adminSmsRouter.get('/sms/campaigns/:campaignId', async (req: Request, res: Response): Promise<void> => {
  if (!requireQueueDatabase(res)) return;
  try {
    await smsBroadcastRepository.markStaleSendingAsUnknown();
    const campaign = await smsBroadcastRepository.getCampaign(String(req.params.campaignId));
    if (!campaign) { res.status(404).json({ error: 'SMS_CAMPAIGN_NOT_FOUND', message: 'صف ارسال مورد نظر پیدا نشد.' }); return; }
    const recipients = await smsBroadcastRepository.getRecipients(campaign.id, 100, 0);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ success: true, campaign, recipients });
  } catch (err) { handleError(res, err, 'SMS_CAMPAIGN_FETCH_ERROR'); }
});

adminSmsRouter.post('/sms/campaigns', rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyFor: (req) => String(req.user?.id || req.ip || 'unknown'), code: 'SMS_CAMPAIGN_CREATE_RATE_LIMIT' }), async (req: Request, res: Response): Promise<void> => {
  if (!requireQueueDatabase(res)) return;
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if ([...message].length < 1 || [...message].length > 500) { res.status(400).json({ error: 'INVALID_SMS_MESSAGE', message: 'متن پیامک باید بین ۱ تا ۵۰۰ نویسه باشد.' }); return; }
  try {
    const campaign = await withTransaction((client) => smsBroadcastRepository.createCampaign(message, req.user!.id, client));
    await auditLogRepository.create({
      actor: req.user!.full_name, actorRole: req.user!.platform_role, action: 'PLATFORM_SMS_BROADCAST_QUEUED',
      target: 'sms-campaign:' + campaign.id, ipAddress: req.ip || '127.0.0.1',
      userAgent: String(req.headers['user-agent'] || 'Unknown'), severity: 'warning', category: 'system',
      details: { campaignId: campaign.id, recipientCount: campaign.totalRecipients },
    }).catch(() => {});
    res.status(201).json({ success: true, campaign, message: 'صف ایجاد شد؛ هیچ پیامکی تا شروع دستی ارسال نمی‌شود.' });
  } catch (err) { handleError(res, err, 'SMS_CAMPAIGN_CREATE_ERROR'); }
});

adminSmsRouter.post('/sms/campaigns/:campaignId/dispatch', rateLimit({ windowMs: 60 * 1000, max: 6, keyFor: (req) => String(req.user?.id || req.ip || 'unknown'), code: 'SMS_DISPATCH_RATE_LIMIT' }), async (req: Request, res: Response): Promise<void> => {
  if (!requireQueueDatabase(res)) return;
  const campaignId = String(req.params.campaignId);
  try {
    const campaign = await smsBroadcastRepository.getCampaign(campaignId);
    if (!campaign) { res.status(404).json({ error: 'SMS_CAMPAIGN_NOT_FOUND', message: 'صف ارسال مورد نظر پیدا نشد.' }); return; }
    if (campaign.status === 'cancelled') { res.status(409).json({ error: 'SMS_CAMPAIGN_CANCELLED', message: 'این صف لغو شده است.' }); return; }
    const provider = await getSmsProvider();
    if (provider.getName() !== 'Kavenegar' || !provider.isConfigured()) {
      res.status(503).json({ error: 'SMS_LIVE_GATEWAY_UNAVAILABLE', message: 'ارسال همگانی فقط با اتصال عملیاتی کاوه‌نگار و کلید فعال امکان‌پذیر است.' }); return;
    }
    let accepted = 0; let failed = 0; let unknown = 0; let processed = 0;
    for (let index = 0; index < SMS_BROADCAST_BATCH_SIZE; index += 1) {
      const recipient = await smsBroadcastRepository.claimNextRecipient(campaignId);
      if (!recipient) break;
      processed += 1;
      const contact = await smsBroadcastRepository.getCurrentSalonContact(recipient.salonId);
      const normalized = contact ? normalizeIranianPhone(contact.phone) : null;
      if (!contact || contact.status !== 'active' || !normalized?.isValid || hashSmsRecipientPhone(normalized.national) !== recipient.phoneHash) {
        await smsBroadcastRepository.completeRecipient(recipient.id, 'failed', { errorCode: 'SMS_RECIPIENT_CONTACT_CHANGED' });
        failed += 1; continue;
      }
      const result = await provider.sendText(normalized.national, recipient.messageText);
      if (result.success) {
        await smsBroadcastRepository.completeRecipient(recipient.id, 'accepted', { messageId: result.messageId }); accepted += 1;
      } else if (result.errorCode === 'SMS_PROVIDER_OUTCOME_UNKNOWN') {
        await smsBroadcastRepository.completeRecipient(recipient.id, 'unknown', { errorCode: result.errorCode }); unknown += 1;
      } else {
        await smsBroadcastRepository.completeRecipient(recipient.id, 'failed', { errorCode: result.errorCode || 'SMS_PROVIDER_REJECTED' }); failed += 1;
      }
    }
    const updatedCampaign = await smsBroadcastRepository.refreshCampaignStatus(campaignId);
    await auditLogRepository.create({
      actor: req.user!.full_name, actorRole: req.user!.platform_role, action: 'PLATFORM_SMS_BROADCAST_BATCH_DISPATCHED',
      target: 'sms-campaign:' + campaignId, ipAddress: req.ip || '127.0.0.1',
      userAgent: String(req.headers['user-agent'] || 'Unknown'), severity: 'warning', category: 'system',
      details: { campaignId, processed, accepted, failed, unknown },
    }).catch(() => {});
    res.status(200).json({ success: true, processed, accepted, failed, unknown, campaign: updatedCampaign, message: 'این مرحله از صف پردازش شد.' });
  } catch (err) { handleError(res, err, 'SMS_DISPATCH_ERROR'); }
});

adminSmsRouter.post('/sms/campaigns/:campaignId/retry-failed', async (req: Request, res: Response): Promise<void> => {
  if (!requireQueueDatabase(res)) return;
  try {
    const campaign = await smsBroadcastRepository.getCampaign(String(req.params.campaignId));
    if (!campaign) { res.status(404).json({ error: 'SMS_CAMPAIGN_NOT_FOUND', message: 'صف ارسال مورد نظر پیدا نشد.' }); return; }
    const requeued = await smsBroadcastRepository.retryFailed(campaign.id);
    const updatedCampaign = await smsBroadcastRepository.refreshCampaignStatus(campaign.id);
    res.status(200).json({ success: true, requeued, campaign: updatedCampaign, message: requeued ? 'پیامک‌های ناموفق واجد شرایط دوباره در صف قرار گرفتند.' : 'پیامک ناموفق واجد شرایط تلاش مجدد وجود ندارد.' });
  } catch (err) { handleError(res, err, 'SMS_RETRY_ERROR'); }
});