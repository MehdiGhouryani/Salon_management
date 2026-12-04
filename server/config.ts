import dotenv from 'dotenv';

// Load .env only in non-production environments to avoid overriding container runtime configurations
if (process.env.NODE_ENV !== 'production') {
  dotenv.config();
}

export type SupportedAppMode = 'development' | 'production' | 'test';
export type SupportedNodeEnv = 'development' | 'production' | 'test';

export interface DatabaseConfig {
  readonly url?: string;
  readonly host: string;
  readonly port: number;
  readonly name: string;
  readonly user: string;
  readonly password?: string;
  readonly ssl: boolean;
  readonly sslRejectUnauthorized: boolean;
  readonly sslCa?: string;
  readonly poolMin: number;
  readonly poolMax: number;
  readonly idleTimeoutMs: number;
  readonly connectionTimeoutMs: number;
  readonly isConfigured: boolean;
}

export interface AuthConfig {
  readonly sessionSecret: string;
  readonly sessionCookieName: string;
  readonly sessionTtlHours: number;
  readonly sessionIdleMinutes: number;
  readonly otpTtlSeconds: number;
  readonly otpResendCooldownSeconds: number;
  readonly otpMaxAttempts: number;
  /** Guest booking authorization grant lifetime (Phase 08). */
  readonly bookingGrantTtlMinutes: number;
  readonly kavenegarApiKey?: string;
  readonly isSmsConfigured: boolean;
  /** Phase 14: provider selection + delivery reliability knobs. */
  readonly smsProvider: 'kavenegar' | 'null';
  readonly smsTemplate: string;
  readonly smsTimeoutMs: number;
  readonly smsMaxAttempts: number;
}


export interface PaymentConfig {
  readonly zarinpalMerchantId?: string;
  readonly zarinpalSandbox: boolean;
  readonly publicBaseUrl?: string;
  readonly returnUrl?: string;
  readonly timeoutMs: number;
  readonly isZarinpalConfigured: boolean;
}

export interface ServerConfig {
  readonly nodeEnv: SupportedNodeEnv;
  readonly appMode: SupportedAppMode;
  readonly isProduction: boolean;
  readonly isDevelopment: boolean;
  /** Phase 19: dev/test-only reset endpoints require this explicit opt-in (default OFF). */
  readonly testEndpointsEnabled: boolean;
  readonly port: number;
  readonly host: string;
  readonly corsOrigins: string[];
  readonly bodyLimit: string;
  /**
   * Explicit reverse-proxy trust policy (Phase 07). Number of trusted proxy
   * hops, or 0/false to trust no proxy (client IP = socket address). Default 0:
   * X-Forwarded-For from unknown proxies is never trusted.
   */
  readonly trustProxy: number | false;
  readonly database: DatabaseConfig;
  readonly auth: AuthConfig;
  readonly payments: PaymentConfig;
  readonly sms: {
    readonly provider: 'kavenegar' | 'null';
    readonly template: string;
    readonly timeoutMs: number;
    readonly maxAttempts: number;
  };
}

export interface DatabaseSslSettings {
  ssl: boolean;
  sslRejectUnauthorized: boolean;
  sslCa?: string;
}

export interface DatabasePoolSettings {
  port: number;
  poolMin: number;
  poolMax: number;
  idleTimeoutMs: number;
  connectionTimeoutMs: number;
}

function parseIntegerSetting(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  const raw = (env[key] || '').trim();
  if (!raw) return fallback;
  if (!/^-?[0-9]+$/.test(raw)) {
    throw new Error(`[ServerConfig] Invalid ${key}: expected a whole number.`);
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(
      `[ServerConfig] Invalid ${key}: expected an integer between ${minimum} and ${maximum}.`
    );
  }
  return parsed;
}

/**
 * Validates PostgreSQL port and pool settings before constructing pg.Pool.
 * Inconsistent min/max or malformed timeout values should fail at startup,
 * not surface later as intermittent connection/runtime failures.
 */
export function parseDatabasePoolSettings(env: NodeJS.ProcessEnv): DatabasePoolSettings {
  const port = parseIntegerSetting(env, 'DB_PORT', 5432, 1, 65535);
  const poolMin = parseIntegerSetting(env, 'DB_POOL_MIN', 2, 0, Number.MAX_SAFE_INTEGER);
  const poolMax = parseIntegerSetting(env, 'DB_POOL_MAX', 10, 1, Number.MAX_SAFE_INTEGER);
  const maxTimerMs = 2_147_483_647;
  const idleTimeoutMs = parseIntegerSetting(env, 'DB_IDLE_TIMEOUT_MS', 30_000, 0, maxTimerMs);
  const connectionTimeoutMs = parseIntegerSetting(env, 'DB_CONNECTION_TIMEOUT_MS', 5_000, 0, maxTimerMs);

  if (poolMin > poolMax) {
    throw new Error('[ServerConfig] Invalid DB_POOL_MIN: it cannot be greater than DB_POOL_MAX.');
  }

  return Object.freeze({ port, poolMin, poolMax, idleTimeoutMs, connectionTimeoutMs });
}

export function parseDatabaseSslSettings(
  env: NodeJS.ProcessEnv,
  isProduction: boolean
): DatabaseSslSettings {
  const rawSsl = (env.DB_SSL || '').trim().toLowerCase();
  if (rawSsl && !['true', 'false'].includes(rawSsl)) {
    throw new Error('[ServerConfig] Invalid DB_SSL: expected true or false.');
  }

  const databaseUrl = (env.DATABASE_URL || '').trim();
  const sslModeRequiresTls = /(?:\?|&)sslmode=(?:require|verify-ca|verify-full)(?:&|$)/i.test(databaseUrl);
  const ssl = rawSsl === 'true' || sslModeRequiresTls;

  const rawVerify = (env.DB_SSL_REJECT_UNAUTHORIZED || 'true').trim().toLowerCase();
  if (!['true', 'false'].includes(rawVerify)) {
    throw new Error('[ServerConfig] Invalid DB_SSL_REJECT_UNAUTHORIZED: expected true or false.');
  }
  const sslRejectUnauthorized = rawVerify === 'true';

  if (isProduction && !sslRejectUnauthorized) {
    throw new Error(
      '[ServerConfig] DB_SSL_REJECT_UNAUTHORIZED=false is forbidden in production. ' +
        'Configure a trusted DB_SSL_CA certificate instead.'
    );
  }

  const rawCa = (env.DB_SSL_CA || '').trim();
  const sslCa = rawCa ? rawCa.replace(/\\n/g, '\n') : undefined;
  if (sslCa && !ssl) {
    throw new Error('[ServerConfig] DB_SSL_CA requires DB_SSL=true or a TLS sslmode in DATABASE_URL.');
  }
  if (sslCa && !sslCa.includes('-----BEGIN CERTIFICATE-----')) {
    throw new Error('[ServerConfig] DB_SSL_CA must contain PEM-encoded certificate material.');
  }

  return Object.freeze({ ssl, sslRejectUnauthorized, sslCa });
}

export function parsePaymentSettings(env: NodeJS.ProcessEnv, isProduction: boolean): PaymentConfig {
  const merchantId = (env.ZARINPAL_MERCHANT_ID || '').trim() || undefined;
  if (merchantId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(merchantId)) {
    throw new Error('[ServerConfig] ZARINPAL_MERCHANT_ID must be a UUID merchant identifier.');
  }

  const rawSandbox = (env.ZARINPAL_SANDBOX || (isProduction ? 'false' : 'true')).trim().toLowerCase();
  if (!['true', 'false'].includes(rawSandbox)) {
    throw new Error('[ServerConfig] Invalid ZARINPAL_SANDBOX: expected true or false.');
  }
  const zarinpalSandbox = rawSandbox === 'true';
  if (isProduction && zarinpalSandbox) {
    throw new Error('[ServerConfig] ZARINPAL_SANDBOX=true is forbidden in production.');
  }

  const parsePublicUrl = (raw: string | undefined, label: string): string | undefined => {
    if (!raw?.trim()) return undefined;
    let url: URL;
    try { url = new URL(raw.trim()); } catch {
      throw new Error(`[ServerConfig] ${label} must be an absolute HTTP(S) URL.`);
    }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error(`[ServerConfig] ${label} must be a clean absolute HTTP(S) URL.`);
    }
    if (isProduction && url.protocol !== 'https:') {
      throw new Error(`[ServerConfig] ${label} must use HTTPS in production.`);
    }
    return url.toString().replace(/\/$/, '');
  };

  const publicBaseUrl = parsePublicUrl(env.PAYMENT_PUBLIC_BASE_URL, 'PAYMENT_PUBLIC_BASE_URL');
  const returnUrl = parsePublicUrl(env.PAYMENT_RETURN_URL, 'PAYMENT_RETURN_URL') || publicBaseUrl;
  const rawTimeout = Number.parseInt(env.PAYMENT_GATEWAY_TIMEOUT_MS || '12000', 10);
  const timeoutMs = Number.isSafeInteger(rawTimeout) && rawTimeout >= 1000 && rawTimeout <= 30000 ? rawTimeout : 12000;

  return Object.freeze({
    zarinpalMerchantId: merchantId,
    zarinpalSandbox,
    publicBaseUrl,
    returnUrl,
    timeoutMs,
    isZarinpalConfigured: Boolean(merchantId && publicBaseUrl && returnUrl),
  });
}

function parseAndValidateConfig(): ServerConfig {
  // 1. Validate NODE_ENV
  const rawNodeEnv = (process.env.NODE_ENV || 'development').trim().toLowerCase();
  const validNodeEnvs: SupportedNodeEnv[] = ['development', 'production', 'test'];
  if (!validNodeEnvs.includes(rawNodeEnv as SupportedNodeEnv)) {
    throw new Error(
      `[ServerConfig] Invalid NODE_ENV: "${process.env.NODE_ENV}". Must be one of: ${validNodeEnvs.join(', ')}`
    );
  }
  const nodeEnv = rawNodeEnv as SupportedNodeEnv;

  // 2. Validate APP_MODE
  const rawAppMode = (process.env.APP_MODE || (nodeEnv === 'production' ? 'production' : 'development'))
    .trim()
    .toLowerCase();
  const validAppModes: SupportedAppMode[] = ['development', 'production', 'test'];
  if (!validAppModes.includes(rawAppMode as SupportedAppMode)) {
    throw new Error(
      `[ServerConfig] Invalid APP_MODE: "${process.env.APP_MODE}". Must be one of: ${validAppModes.join(', ')}`
    );
  }
  const appMode = rawAppMode as SupportedAppMode;

  // 3. Validate PORT
  const rawPort = process.env.PORT || '3000';
  const parsedPort = parseInt(rawPort, 10);
  if (isNaN(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error(`[ServerConfig] Invalid PORT: "${rawPort}". Must be an integer between 1 and 65535.`);
  }

  // 4. Validate HOST
  const host = (process.env.HOST || '0.0.0.0').trim();

  // 5. Parse CORS Origins
  const rawCors = (process.env.CORS_ORIGIN || '').trim();
  const corsOrigins = rawCors
    ? rawCors.split(',').map((o) => o.trim()).filter(Boolean)
    : [];

  const bodyLimit = (process.env.BODY_LIMIT || '1mb').trim();

  // 5b. Explicit reverse-proxy trust (Phase 07): TRUST_PROXY_COUNT must be set
  // deliberately by the operator when running behind a known proxy. Unsafe
  // default: trust nothing, so client-supplied forwarding headers cannot
  // influence rate limiting, audit records, or session metadata.
  let trustProxy: number | false = false;
  const rawTrustProxy = (process.env.TRUST_PROXY_COUNT || '').trim();
  if (rawTrustProxy) {
    const parsedTrust = parseInt(rawTrustProxy, 10);
    if (isNaN(parsedTrust) || parsedTrust < 0 || parsedTrust > 5) {
      throw new Error(`[ServerConfig] Invalid TRUST_PROXY_COUNT: "${rawTrustProxy}". Must be an integer between 0 and 5.`);
    }
    trustProxy = parsedTrust === 0 ? false : parsedTrust;
  }

  const isProduction = nodeEnv === 'production' || appMode === 'production';
  const isDevelopment = !isProduction;

  // Phase 19: the dev/test-only reset endpoints (/api/dev/reset-rate-limiters,
  // /api/dev/reset-e2e-bookings) require this EXPLICIT flag, ON TOP of
  // non-production mode. Default is OFF: a development or staging process must
  // deliberately opt in, so the routes can never be silently available. The
  // isProduction guard is hard-coded into the expression — even an operator
  // error setting the flag in a production environment cannot enable them.
  const testEndpointsEnabled =
    !isProduction && (process.env.ENABLE_TEST_ENDPOINTS || '').trim() === 'true';

  // 6. Parse and validate Database Configuration
  const rawDatabaseUrl = (process.env.DATABASE_URL || '').trim();
  if (rawDatabaseUrl && !rawDatabaseUrl.startsWith('postgres://') && !rawDatabaseUrl.startsWith('postgresql://')) {
    throw new Error('[ServerConfig] Invalid DATABASE_URL: must start with postgresql:// or postgres://');
  }

  const dbHost = (process.env.DB_HOST || '').trim();
  const dbPool = parseDatabasePoolSettings(process.env);
  const dbName = (process.env.DB_NAME || 'nobatara').trim();
  const dbUser = (process.env.DB_USER || 'postgres').trim();
  const dbPassword = process.env.DB_PASSWORD ? process.env.DB_PASSWORD.trim() : undefined;
  const dbSslSettings = parseDatabaseSslSettings(process.env, isProduction);
  const dbSsl = dbSslSettings.ssl;

  // Database is configured if a connection URL is present or a non-empty DB_HOST is explicitly set
  const isDatabaseConfigured = Boolean(rawDatabaseUrl || dbHost);

  // Production fail-fast: NobatAra refuses to start without persistent storage.
  // Simulated/in-memory persistence is a development-only affordance and must
  // never silently back a production deployment.
  if (isProduction && !isDatabaseConfigured) {
    throw new Error(
      '[ServerConfig] In production, a PostgreSQL database is mandatory. ' +
        'Set DATABASE_URL (or DB_HOST/DB_NAME/DB_USER/DB_PASSWORD). ' +
        'NobatAra refuses to start in production without persistent storage.'
    );
  }

  const database: DatabaseConfig = Object.freeze({
    url: rawDatabaseUrl || undefined,
    host: dbHost || 'localhost',
    port: dbPool.port,
    name: dbName,
    user: dbUser,
    password: dbPassword,
    ssl: dbSsl,
    sslRejectUnauthorized: dbSslSettings.sslRejectUnauthorized,
    sslCa: dbSslSettings.sslCa,
    poolMin: dbPool.poolMin,
    poolMax: dbPool.poolMax,
    idleTimeoutMs: dbPool.idleTimeoutMs,
    connectionTimeoutMs: dbPool.connectionTimeoutMs,
    isConfigured: isDatabaseConfigured,
  });

  // 7. Parse and validate Authentication Configuration
  const rawSessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (isProduction && (!rawSessionSecret || rawSessionSecret.length < 32)) {
    throw new Error(
      '[ServerConfig] In production, SESSION_SECRET must be set and contain at least 32 characters.'
    );
  }
  const sessionSecret = rawSessionSecret || 'dev-insecure-nobatara-session-secret-change-in-production';
  const sessionCookieName = (process.env.SESSION_COOKIE_NAME || 'nobatara_session').trim();
  const sessionTtlHours = parseInt(process.env.SESSION_TTL_HOURS || '336', 10); // 14 days
  const sessionIdleMinutes = parseInt(process.env.SESSION_IDLE_MINUTES || '120', 10); // 2 hours

  const otpTtlSeconds = parseInt(process.env.OTP_TTL_SECONDS || '120', 10); // 2 minutes
  const otpResendCooldownSeconds = parseInt(process.env.OTP_RESEND_COOLDOWN_SECONDS || '60', 10); // 1 minute
  const otpMaxAttempts = parseInt(process.env.OTP_MAX_ATTEMPTS || '3', 10);
  const bookingGrantTtlMinutes = parseInt(process.env.BOOKING_GRANT_TTL_MINUTES || '15', 10);

  const kavenegarApiKey = process.env.KAVENEGAR_API_KEY ? process.env.KAVENEGAR_API_KEY.trim() : undefined;
  const isSmsConfigured = Boolean(kavenegarApiKey);

  // 8. SMS provider selection + delivery knobs (Phase 14)
  const rawSmsProvider = (process.env.SMS_PROVIDER || 'kavenegar').trim().toLowerCase();
  if (!['kavenegar', 'null'].includes(rawSmsProvider)) {
    throw new Error(
      `[ServerConfig] Invalid SMS_PROVIDER: "${rawSmsProvider}". Supported: kavenegar, null.`
    );
  }
  const smsProvider = rawSmsProvider as 'kavenegar' | 'null';
  const smsTemplate = (process.env.SMS_TEMPLATE || 'nobatara-otp').trim();
  const smsTimeoutMsRaw = parseInt(process.env.SMS_TIMEOUT_MS || '10000', 10);
  const smsTimeoutMs = isNaN(smsTimeoutMsRaw) || smsTimeoutMsRaw < 1000 || smsTimeoutMsRaw > 60000 ? 10000 : smsTimeoutMsRaw;
  const smsMaxAttemptsRaw = parseInt(process.env.SMS_MAX_ATTEMPTS || '2', 10);
  const smsMaxAttempts = isNaN(smsMaxAttemptsRaw) || smsMaxAttemptsRaw < 1 || smsMaxAttemptsRaw > 3 ? 2 : smsMaxAttemptsRaw;

  const auth: AuthConfig = Object.freeze({
    sessionSecret,
    sessionCookieName,
    sessionTtlHours: isNaN(sessionTtlHours) ? 336 : sessionTtlHours,
    sessionIdleMinutes: isNaN(sessionIdleMinutes) ? 120 : sessionIdleMinutes,
    otpTtlSeconds: isNaN(otpTtlSeconds) ? 120 : otpTtlSeconds,
    otpResendCooldownSeconds: isNaN(otpResendCooldownSeconds) ? 60 : otpResendCooldownSeconds,
    otpMaxAttempts: isNaN(otpMaxAttempts) ? 3 : otpMaxAttempts,
    bookingGrantTtlMinutes: isNaN(bookingGrantTtlMinutes) || bookingGrantTtlMinutes <= 0 ? 15 : bookingGrantTtlMinutes,
    kavenegarApiKey,
    isSmsConfigured,
    smsProvider,
    smsTemplate,
    smsTimeoutMs,
    smsMaxAttempts,
  });

  if (isProduction && !isSmsConfigured) {
    // Non-fatal: SMS provider fails closed per request, but operators must know.
    console.warn(
      '[ServerConfig] Production warning: KAVENEGAR_API_KEY is not set. ' +
        'OTP delivery will fail closed until a real SMS provider is configured.'
    );
  }
  if (isProduction && smsProvider === 'null') {
    console.warn(
      '[ServerConfig] Production warning: SMS_PROVIDER=null — OTP delivery is ' +
        'EXPLICITLY DISABLED. Login and booking flows will reject OTP requests ' +
        'until a real provider is configured.'
    );
  }

  const payments = parsePaymentSettings(process.env, isProduction);

  return Object.freeze({
    nodeEnv,
    appMode,
    isProduction,
    isDevelopment,
    testEndpointsEnabled,
    port: parsedPort,
    host,
    corsOrigins,
    bodyLimit,
    trustProxy,
    database,
    auth,
    payments,
    sms: Object.freeze({
      provider: smsProvider,
      template: smsTemplate,
      timeoutMs: smsTimeoutMs,
      maxAttempts: smsMaxAttempts,
    }),
  });
}

export const config: ServerConfig = parseAndValidateConfig();
