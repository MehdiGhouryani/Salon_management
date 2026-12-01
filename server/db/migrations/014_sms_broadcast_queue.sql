-- Migration 014: controlled, durable platform SMS broadcast queue
-- Recipient numbers are represented by masked values plus keyed HMAC digests.
-- The live phone is re-read from the salon record at dispatch time.

CREATE TABLE IF NOT EXISTS sms_broadcast_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  message_text VARCHAR(1000) NOT NULL CHECK (char_length(message_text) BETWEEN 1 AND 500),
  total_recipients INTEGER NOT NULL DEFAULT 0 CHECK (total_recipients >= 0),
  status VARCHAR(32) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'completed', 'completed_with_errors', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS sms_broadcast_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES sms_broadcast_campaigns(id) ON DELETE CASCADE,
  salon_id VARCHAR(64) NULL REFERENCES salons(id) ON DELETE SET NULL,
  salon_name VARCHAR(128) NOT NULL,
  masked_phone VARCHAR(20) NOT NULL,
  phone_hash CHAR(64) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sending', 'accepted', 'failed', 'unknown', 'cancelled')),
  attempt_count SMALLINT NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
  provider_message_id VARCHAR(128) NULL,
  error_code VARCHAR(64) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campaign_id, phone_hash)
);

CREATE INDEX IF NOT EXISTS idx_sms_broadcast_campaigns_created
  ON sms_broadcast_campaigns(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sms_broadcast_recipients_campaign_status
  ON sms_broadcast_recipients(campaign_id, status, created_at);
