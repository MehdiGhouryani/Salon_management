-- Migration 015: per-salon public booking and customer notification preferences.
-- Preserve the previous default behavior for existing and newly created salons.
ALTER TABLE salons
  ADD COLUMN IF NOT EXISTS online_booking_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sms_notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE;
