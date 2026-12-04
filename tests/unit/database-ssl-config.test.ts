import { describe, expect, it } from 'vitest';
import { parseDatabasePoolSettings, parseDatabaseSslSettings } from '../../server/config.ts';

describe('PostgreSQL TLS configuration', () => {
  it('keeps TLS off by default for local development and verifies certificates when enabled', () => {
    expect(parseDatabaseSslSettings({}, false)).toMatchObject({
      ssl: false,
      sslRejectUnauthorized: true,
      sslCa: undefined,
    });

    expect(parseDatabaseSslSettings({ DB_SSL: 'true' }, false)).toMatchObject({
      ssl: true,
      sslRejectUnauthorized: true,
    });
  });

  it('enables TLS for require, verify-ca and verify-full URL modes', () => {
    for (const mode of ['require', 'verify-ca', 'verify-full']) {
      expect(
        parseDatabaseSslSettings({ DATABASE_URL: `postgresql://db.example/nobatara?sslmode=${mode}` }, false).ssl
      ).toBe(true);
    }
  });

  it('accepts an explicitly supplied PEM CA and expands escaped newlines', () => {
    const ca = '-----BEGIN CERTIFICATE-----\\nMIIBtest\\n-----END CERTIFICATE-----';
    const parsed = parseDatabaseSslSettings({ DB_SSL: 'true', DB_SSL_CA: ca }, true);
    expect(parsed.sslCa).toBe('-----BEGIN CERTIFICATE-----\nMIIBtest\n-----END CERTIFICATE-----');
    expect(parsed.sslRejectUnauthorized).toBe(true);
  });

  it('rejects disabled certificate verification in Production', () => {
    expect(() =>
      parseDatabaseSslSettings(
        { DB_SSL: 'true', DB_SSL_REJECT_UNAUTHORIZED: 'false' },
        true
      )
    ).toThrow(/forbidden in production/i);
  });

  it('validates boolean values and rejects a CA without TLS', () => {
    expect(() => parseDatabaseSslSettings({ DB_SSL: 'yes' }, false)).toThrow(/Invalid DB_SSL/);
    expect(() =>
      parseDatabaseSslSettings({ DB_SSL_CA: '-----BEGIN CERTIFICATE-----' }, false)
    ).toThrow(/requires DB_SSL/);
    expect(() =>
      parseDatabaseSslSettings({ DB_SSL: 'true', DB_SSL_CA: 'not-a-certificate' }, false)
    ).toThrow(/PEM-encoded/);
  });
});


describe('PostgreSQL connection pool configuration', () => {
  it('uses stable defaults and accepts explicit valid settings', () => {
    expect(parseDatabasePoolSettings({})).toEqual({
      port: 5432,
      poolMin: 2,
      poolMax: 10,
      idleTimeoutMs: 30000,
      connectionTimeoutMs: 5000,
    });

    expect(parseDatabasePoolSettings({
      DB_PORT: '5433',
      DB_POOL_MIN: '0',
      DB_POOL_MAX: '20',
      DB_IDLE_TIMEOUT_MS: '0',
      DB_CONNECTION_TIMEOUT_MS: '12000',
    })).toEqual({
      port: 5433,
      poolMin: 0,
      poolMax: 20,
      idleTimeoutMs: 0,
      connectionTimeoutMs: 12000,
    });
  });

  it('rejects malformed, fractional, negative and out-of-range database settings', () => {
    for (const [key, value] of [
      ['DB_PORT', '5432abc'],
      ['DB_PORT', '65536'],
      ['DB_PORT', '0'],
      ['DB_POOL_MIN', '-1'],
      ['DB_POOL_MIN', '1.5'],
      ['DB_POOL_MAX', '0'],
      ['DB_POOL_MAX', '10x'],
      ['DB_IDLE_TIMEOUT_MS', '-1'],
      ['DB_IDLE_TIMEOUT_MS', '2147483648'],
      ['DB_CONNECTION_TIMEOUT_MS', '5s'],
    ]) {
      expect(() => parseDatabasePoolSettings({ [key]: value })).toThrow(new RegExp(key));
    }
  });

  it('rejects an idle pool size greater than the maximum pool size', () => {
    expect(() => parseDatabasePoolSettings({
      DB_POOL_MIN: '11',
      DB_POOL_MAX: '10',
    })).toThrow(/DB_POOL_MIN.*DB_POOL_MAX/);
  });
});
