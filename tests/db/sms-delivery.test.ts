/**
 * SMS delivery attempt persistence against a real PostgreSQL database.
 * No live SMS gateway is called by these repository-level tests.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DB_TESTS_ENABLED, initDatabaseUnderTest, type DbUnderTest } from './_setup.ts';

let db: DbUnderTest;
let repository: typeof import('../../server/repositories/smsDeliveryRepository.ts')['smsDeliveryRepository'];
const attemptIds: string[] = [];

describe.skipIf(!DB_TESTS_ENABLED)('PostgreSQL SMS delivery attempt tracking', () => {
  beforeAll(async () => {
    db = await initDatabaseUnderTest();
    const module = await import('../../server/repositories/smsDeliveryRepository.ts');
    repository = module.smsDeliveryRepository;
  }, 120_000);

  afterAll(async () => {
    if (db?.raw) {
      if (attemptIds.length > 0) {
        await db.raw.query('DELETE FROM sms_delivery_attempts WHERE id = ANY($1::uuid[])', [attemptIds]);
      }
      await db.raw.end();
    }
  });

  it('persists pending, provider-accepted and failed states without storing OTP or full phone', async () => {
    const before = await repository.getPlatformOverview();
    const acceptedId = await repository.createAttempt({
      provider: 'TestSmsProvider', purpose: 'login', maskedPhone: '0912****89',
    });
    attemptIds.push(acceptedId);

    const pending = await repository.getPlatformOverview();
    expect(pending.total).toBe(before.total + 1);
    expect(pending.pending).toBe(before.pending + 1);

    await repository.completeAttempt(acceptedId, { success: true, messageId: 'provider-msg-013' });
    const accepted = await repository.getPlatformOverview();
    expect(accepted.total).toBe(before.total + 1);
    expect(accepted.accepted).toBe(before.accepted + 1);
    expect(accepted.pending).toBe(before.pending);

    const failedId = await repository.createAttempt({
      provider: 'TestSmsProvider', purpose: 'booking_verification', maskedPhone: '0936****67',
    });
    attemptIds.push(failedId);
    await repository.completeAttempt(failedId, { success: false, errorCode: 'SMS_PROVIDER_NO_CREDIT' });

    const final = await repository.getPlatformOverview();
    expect(final.total).toBe(before.total + 2);
    expect(final.accepted).toBe(before.accepted + 1);
    expect(final.failed).toBe(before.failed + 1);
    expect(final.pending).toBe(before.pending);

    const rows = await db.raw.query(
      'SELECT id, provider, purpose, masked_phone, status, provider_message_id, error_code FROM sms_delivery_attempts WHERE id = ANY($1::uuid[])',
      [attemptIds]
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.find((row: any) => row.id === acceptedId)?.status).toBe('accepted');
    expect(rows.rows.find((row: any) => row.id === failedId)?.status).toBe('failed');
    const serialized = JSON.stringify(rows.rows);
    expect(serialized).toContain('0912****89');
    expect(serialized).not.toContain('09123456789');
    expect(serialized).not.toContain('654321');
    expect(serialized).toContain('provider-msg-013');
  });
});
