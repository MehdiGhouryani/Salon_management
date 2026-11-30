-- Migration 012: index the exact active duplicate-booking lookup.
-- The booking service checks phone + salon + service + canonical date + time.
-- A partial index keeps cancelled history out of this hot-path lookup.
CREATE INDEX IF NOT EXISTS idx_appointments_client_duplicate_lookup
  ON appointments (client_phone, salon_id, service_id, booking_date_greg, booking_time)
  WHERE status <> 'cancelled' AND booking_date_greg IS NOT NULL;
