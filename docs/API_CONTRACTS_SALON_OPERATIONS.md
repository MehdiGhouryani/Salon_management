# NobatAra — Salon Operational API Contract (Phase 10)

**Status:** IMPLEMENTED & TESTED
**Base URL:** `/api/salon/:salonId`
**Auth:** session cookie (`nobatara_session`) or Bearer token. Every route passes the
router-level tenant gate `requireSalonMembership('owner','manager','staff')`; per-route
permissions use `requireSalonPermission(...)`. All state mutations are CSRF-protected
(`X-NobatAra-Client` header or same-origin). All errors follow the shared contract
`{ "success": false, "error": CODE, "message": "…" }` with correct HTTP status.

**Tenant safety:** every query and mutation is scoped by `salon_id`; cross-salon access
returns `403 FORBIDDEN_SALON_ACCESS`; related entities (staff/service/appointment)
are validated to belong to the salon before use.

**Pagination:** list endpoints accept `limit` (1–200, default 50) and `offset` and
return `{ items..., total, limit, offset }` — never unbounded.

---

## 1. Salon profile

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/profile` | membership | salon record incl. public storefront fields, `online_booking_enabled`, `sms_notifications_enabled` |
| PATCH | `/profile` | `manage_settings` | tagline, phone, address, city, bannerImage, galleryImages, features, `onlineBookingEnabled:boolean`, `smsNotificationsEnabled:boolean` (audit-logged); invalid preference types return `400 INVALID_SALON_PREFERENCE` |

Business status changes (`active/suspended/...`) are super-admin only
(`PUT /api/admin/salons/:id/status`) and never exposed to the salon panel.

## 2. Services

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/services` | membership | `?includeInactive=true` |
| POST | `/services` | `manage_services` | name/category/price≥0/duration>0/description/isActive; price is a safe integer, duration defaults to 60 and must be a positive safe integer; malformed values return 400 |
| PATCH | `/services/:serviceId` | `manage_services` | validated partial update; integer price ≥0, positive integer duration, bounded text fields and boolean `isActive`; malformed values return 400 |
| DELETE | `/services/:serviceId` | `manage_services` | soft-deactivate (preserves appointment history) |

Service input validation is enforced by the API as well as the form: `price` must be a non-negative safe integer (zero is allowed), `durationMinutes` must be a positive safe integer (default `60` on create), and text/boolean fields must have the expected type and fit the database column lengths. Invalid input is rejected with HTTP `400` before a write; `PATCH` does not persist partial changes when any supplied field is invalid.

## 3. Staff

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/staff` | membership | staff roster |
| POST | `/staff` | `manage_staff` | name/phone/role/specialty/avatarUrl/rating/isActive |
| PATCH | `/staff/:staffId` | `manage_staff` | partial update incl. `isActive:false` (deactivation) |
| POST | `/staff/:staffId/services` | `manage_staff` | add service assignment (+custom price/duration) |
| PUT | `/staff/:staffId/services` | `manage_staff` | accepts legacy `serviceIds` or full `assignments` with `serviceId`, `customPrice`, `customDurationMinutes`, `isPrimary`; empty array clears assignments |
| DELETE | `/staff/:staffId/services/:serviceId` | `manage_staff` | unassign — `404 ASSIGNMENT_NOT_FOUND` if absent |

**Assignment behavior:** `POST /staff/:staffId/services` with `serviceIds` is additive; the single-service `serviceId` form can set `customPrice`, `customDuration`, and `isPrimary`. `PUT` accepts either the legacy `serviceIds` list or a complete `assignments` list. In the latter, `customPrice` and `customDurationMinutes` accept non-negative/positive safe integers respectively; `null` clears an override to use the catalog value, while an omitted property preserves the current value. `isPrimary` is also returned and preserved. The GET roster returns `assignedServices[]` with `serviceId`, `customPrice`, `customDurationMinutes`, and `isPrimary`.

**Specialist-specific booking terms:** the salon manager UI exposes optional custom price and duration for each assigned service. A blank field uses that service's catalog price/duration; zero is a valid custom price. Public availability returns each available slot with the specific `staffId`, `staffName`, `price`, and `durationMinutes` that make that interval available. When the customer selects “first available specialist”, the customer flow submits that same slot's specialist ID. The server independently reloads the assignment, calculates the end time and price, checks the specialist's working hours/appointments, and saves the authoritative amount in the appointment price snapshot and the calculated interval in `end_time`; no client-supplied price or duration is trusted.

When an appointment is rescheduled, the target specialist's effective duration is used for overlap and the new `end_time`. Changing the specialist also updates the appointment price snapshot to the target specialist's effective price; moving an appointment with the same specialist preserves its already-quoted price. Public service-catalog prices are labelled as base rates because the final rate can vary by specialist.

## 4. Schedule

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/working-hours` | membership | `{ workingHours (salon-level), staffHours[], exceptions }` |
| PUT | `/working-hours` | `manage_settings` | replaces salon-level weekly hours (transactional) |
| PUT | `/working-hours/staff/:staffId` | `manage_settings` | replaces ONE specialist's weekly overrides (transactional); an empty `hours` array inherits salon hours; `404 STAFF_NOT_FOUND` for foreign staff |
| POST | `/exceptions` | `manage_settings` | adds a salon-wide or staff-specific blocking exception; dates are real `YYYY-MM-DD`; paired `startTime/endTime` (HH:MM) creates a timed break; `isAvailable:true` is rejected |
| DELETE | `/exceptions/:exceptionId` | `manage_settings` | removes an existing salon-scoped exception |

**Schedule rules:** weekly arrays accept at most one row per Saturday-first day (0–6), strict 24-hour `HH:MM` strings and a boolean `isClosed`; invalid ranges and duplicate days are rejected with HTTP 400. A specialist may narrow or close the salon's opening window but cannot extend it or open a day when the salon is closed/unconfigured. The booking engine and capacity calculation both use the intersection of salon and specialist hours. Leaving a specialist day out of the override list means “follow salon hours”; sending an empty `hours` array resets every day to that inherited behavior.

**Calendar exceptions:** `POST /exceptions` supports all-day and timed blocking exceptions for the whole salon or one specialist. `startTime` and `endTime` must be supplied together, use valid `HH:MM` and form a positive interval. Supported exception types are `holiday`, `sick_leave`, `personal`, `special_hours`, and `emergency`; `reason` is required and limited to 255 characters. The current model is blocking-only: positive extra opening windows (`isAvailable:true`) are not supported and are rejected rather than being accepted but ignored by booking availability.

## 5. Appointments

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/appointments` | membership | filters: `status, date, staffId, search, from, to`; `from/to` are inclusive Gregorian `YYYY-MM-DD`; pagination `limit/offset` (max 200); response `{ appointments, total, limit, offset }` |
| GET | `/appointments/availability` | `manage_calendar` | live slots for `serviceId, date, staffId`; optional `excludeAppointmentId` removes only the appointment currently being edited; remains available when public online booking is disabled |
| GET | `/reports/operations` | `manage_calendar` | date-scoped summary of appointment statuses, collected/pending amounts and specialist breakdown; `from`/`to` are required and limited to 366 days |

**Manager CSV export:** the operational report screen can download the currently loaded date range as a UTF-8 CSV file (with BOM for Persian Excel compatibility). The export contains one salon summary row plus one row per specialist and includes counts and financial totals; it is generated from the same authorized report response and does not issue a separate data request. CSV cells pass through the shared formula-injection sanitizer.
| GET | `/appointments/:appointmentId` | membership | single appointment (tenant-scoped) |
| POST | `/appointments` | `manage_calendar` | manual booking — SAME engine as public booking (schedule rules, eligibility, past-date policy, advisory lock); returns 201 `{ appointment, trackingCode }` |
| PATCH | `/appointments/:appointmentId/status` | `manage_calendar` | atomic status transition; cancellation requires a 3–500 character reason stored with the appointment; managers can register `no_show`; concurrent/stale updates return `409 INVALID_STATUS_TRANSITION` |
| PATCH | `/appointments/:appointmentId/reschedule` | `manage_calendar` | single reschedule engine: rules + advisory lock + overlap inside the transaction |

**Date-range and calendar behavior:** `from` and `to` filter the canonical Gregorian booking date inclusively; the response always includes the total matching count so callers can page until the range is complete. Date values originating from PostgreSQL `DATE` columns are normalized in the manager client to `YYYY-MM-DD`, whether the JSON driver supplies a date-only value or an ISO timestamp. The salon manager's weekly calendar uses the Saturday–Friday week in `Asia/Tehran`, requests all pages for the selected week in batches of at most 200, and displays the actual appointments alongside salon/specialist weekly hours and blocking exceptions. The calendar can filter appointments, staff hours and staff exceptions by a selected specialist; salon-wide exceptions remain visible. For a future day, the manager can choose a start time and open the existing manual-booking sheet with that date, time and specialist prefilled. The form submits through the same `POST /appointments` endpoint and booking engine; schedule, service assignment, conflicts and past-time rules are rechecked by the server. The appointment detail editor requests live slots from `GET /appointments/availability` for the selected date, service and specialist; it excludes the current appointment from its own conflict calculation, but the final PATCH still revalidates the move atomically. The quick-book calendar action remains a requested start time, not a confirmed free slot.

**Transition map:** `pending → confirmed|cancelled|no_show`,
`confirmed → completed|cancelled|no_show`, `completed/cancelled/no_show` are terminal.

## 6. Customers

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/customers` | membership | `?search=&limit=&offset=`; salon-scoped (`salon_clients`); response `{ customers, total, limit, offset, piiRestricted }` |
| GET | `/customers/:clientId` | membership | `404 CUSTOMER_NOT_FOUND` when the client is not linked to this salon |

**PII policy:** owners/managers see full contact data (phone/email/notes).
Staff/receptionist see name + masked phone (`0936****02`), `email/notes: null`,
and `piiRestricted: true`. Records come only from real bookings of this salon —
cross-salon customer records are unreachable by construction.

## 7. Operational dashboard

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/dashboard/overview` | membership | `?date=YYYY-MM-DD` (Jalali accepted); returns today's counts, revenue, capacity, `urgentActions`, and `upcomingAppointments` (next 10 from Tehran-now, pending/confirmed only) |

## 8. Settings

Persisted salon configuration = profile fields (see 1), including `onlineBookingEnabled`
and `smsNotificationsEnabled`, plus schedule (see 4). The former defaults to `true`;
when `false`, public availability and booking return `409 ONLINE_BOOKING_DISABLED`.
The SMS flag is a durable salon preference only; automated appointment reminders and
a background dispatcher are not implemented by this setting. Provider credentials
remain platform-level configuration in super-admin integration settings (or the
server environment), never a salon-panel secret. No fake success responses are emitted.

---

## Example: paginated customer list (owner)

```http
GET /api/salon/sal-101/customers?search=0936&limit=1&offset=0
Authorization: Bearer <session-token>
X-NobatAra-Client: web
```

```json
{
  "success": true,
  "customers": [
    {
      "id": "cli-…",
      "fullName": "مشتری نمونه دو",
      "phone": "09362000002",
      "email": null,
      "notes": null,
      "totalBookings": 1,
      "totalSpent": 2400000,
      "lastVisitAt": "2026-11-12T20:00:00.000Z"
    }
  ],
  "total": 2,
  "limit": 1,
  "offset": 0,
  "piiRestricted": false
}
```

## Example: staff weekly hours (owner)

```http
PUT /api/salon/sal-101/working-hours/staff/stf-101
Content-Type: application/json
X-NobatAra-Client: web
```

```json
{ "hours": [ { "dayOfWeek": 0, "startTime": "09:00", "endTime": "17:00", "isClosed": false } ] }
```

→ `200 { "success": true, "workingHours": [ … ] }`

## Error codes (salon operations)

`FORBIDDEN_SALON_ACCESS` (403) · `FORBIDDEN_SALON_PERMISSION` (403) ·
`SALON_NOT_FOUND` / `SERVICE_NOT_FOUND` / `STAFF_NOT_FOUND` /
`CUSTOMER_NOT_FOUND` / `ASSIGNMENT_NOT_FOUND` / `APPOINTMENT_NOT_FOUND` (404) ·
`INVALID_HOURS_FORMAT` / `INVALID_HOURS_ENTRY` / `INVALID_HOURS_RANGE` /
`INVALID_BOOKING_DATE` / `INVALID_BOOKING_TIME` / `INVALID_DATE` /
`MISSING_REQUIRED_FIELDS` / `MISSING_BOOKING_FIELDS` / `INVALID_PHONE` /
`INVALID_CLIENT_NAME` / `STAFF_NOT_ELIGIBLE_FOR_SERVICE` /
`PAST_DATE_NOT_ALLOWED` / `PAST_TIME_NOT_ALLOWED` /
`WORKING_HOURS_NOT_CONFIGURED` / `SALON_CLOSED` / `SCHEDULE_EXCEPTION_BLOCKED` /
`OUTSIDE_WORKING_HOURS` / `SLOT_ALREADY_TAKEN` / `SLOT_UNAVAILABLE` /
`DUPLICATE_BOOKING` / `INVALID_STATUS_TRANSITION` (409) /
`APPOINTMENT_NOT_CANCELLABLE` (409) / `INVALID_SALON_PREFERENCE` (400) / `BOOKING_GRANT_INVALID` /
`BOOKING_GRANT_EXPIRED` / `BOOKING_GRANT_ALREADY_USED` / `GRANT_PHONE_MISMATCH`
(401/403) · `RATE_LIMITED` (429) · `DATABASE_UNAVAILABLE` (503)
