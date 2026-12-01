/** Real-PostgreSQL tests for the manually dispatched SMS broadcast queue. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DB_TESTS_ENABLED, initDatabaseUnderTest, type DbUnderTest } from './_setup.ts';
let db: DbUnderTest;
let repository: typeof import('../../server/repositories/smsBroadcastRepository.ts')['smsBroadcastRepository'];
let campaignId = '';

describe.skipIf(!DB_TESTS_ENABLED)('PostgreSQL SMS broadcast queue', () => {
  beforeAll(async () => {
    db = await initDatabaseUnderTest();
    repository = (await import('../../server/repositories/smsBroadcastRepository.ts')).smsBroadcastRepository;
  }, 120_000);
  afterAll(async () => {
    if (db?.raw) {
      if (campaignId) await db.raw.query('DELETE FROM sms_broadcast_campaigns WHERE id = $1', [campaignId]);
      await db.raw.end();
    }
  });
  it('creates a privacy-safe active-salon queue, claims a row, records failure and retries it once', async () => {
    const preview = await repository.getAudiencePreview();
    expect(preview.activeSalons).toBeGreaterThan(0);
    expect(preview.eligibleRecipients).toBeGreaterThan(0);
    const created = await db.withTransaction((client: any) => repository.createCampaign('اطلاع‌رسانی آزمایشی (بدون ارسال واقعی)', '00000000-0000-4000-8000-000000000001', client));
    campaignId = created.id;
    expect(created.totalRecipients).toBe(preview.eligibleRecipients);
    expect(created.queuedCount).toBe(created.totalRecipients);
    const rowsBefore = await repository.getRecipients(campaignId, 100, 0);
    expect(rowsBefore.length).toBeGreaterThan(0);
    expect(rowsBefore[0].maskedPhone).toMatch(/\*{2,}/);
    expect(JSON.stringify(rowsBefore)).not.toContain('09370000001');
    const claimed = await repository.claimNextRecipient(campaignId);
    expect(claimed).toBeTruthy();
    expect(claimed?.attemptCount).toBe(1);
    await repository.completeRecipient(claimed!.id, 'failed', { errorCode: 'SMS_PROVIDER_NO_CREDIT' });
    expect(await repository.retryFailed(campaignId)).toBe(1);
    const reclaimed = await repository.claimNextRecipient(campaignId);
    expect(reclaimed?.id).toBe(claimed?.id);
    expect(reclaimed?.attemptCount).toBe(2);
    await repository.completeRecipient(reclaimed!.id, 'accepted', { messageId: 'kavenegar-test-id' });
    const final = await repository.refreshCampaignStatus(campaignId);
    expect(final?.acceptedCount).toBe(1);
    expect(final?.queuedCount).toBe(created.totalRecipients - 1);
    const stored = await db.raw.query('SELECT masked_phone, phone_hash, status, attempt_count FROM sms_broadcast_recipients WHERE campaign_id = $1', [campaignId]);
    expect(stored.rows.length).toBe(created.totalRecipients);
    expect(JSON.stringify(stored.rows)).not.toContain('09370000001');
    expect(stored.rows.every((row: any) => /^[0-9a-f]{64}$/.test(row.phone_hash))).toBe(true);
  });
});