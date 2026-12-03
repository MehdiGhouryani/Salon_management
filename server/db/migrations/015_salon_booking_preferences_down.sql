ALTER TABLE salons
  DROP COLUMN IF EXISTS sms_notifications_enabled,
  DROP COLUMN IF EXISTS online_booking_enabled;
