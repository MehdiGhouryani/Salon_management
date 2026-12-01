-- Migration 013: durable, privacy-safe SMS OTP delivery attempt tracking
-- No OTP values, message bodies, full phone numbers or raw provider responses are persisted.

CREATE TABLE IF NOT EXISTS sms_delivery_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider VARCHAR(64) NOT NULL,
  purpose VARCHAR(32) NOT NULL
    CHECK (purpose IN ('login', 'booking_verification', 'admin_step_up')),
  masked_phone VARCHAR(20) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'failed')),
  provider_message_id VARCHAR(128) NULL,
  error_code VARCHAR(64) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_sms_delivery_attempts_created
  ON sms_delivery_attempts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sms_delivery_attempts_status_created
  ON sms_delivery_attempts(status, created_at DESC);
