# NobatAra — Known Issues, Risks & Architectural Gaps

**Baseline audit:** 2026-10-19  
**Current reconciliation:** 2026-12-01  

Sections 1–3 below preserve the October 2026 pre-hardening findings for historical
traceability. They are not a list of currently exploitable vulnerabilities. Their
remediation evidence is summarized in the ledger; current unfinished capabilities
and operator prerequisites are listed in the final section.

---

## 1. High-Severity Security & Privacy Vulnerabilities

### ISSUE-SEC-01: Client-Side Persona Switching Grants Unrestricted Admin Access
- **Source Location:** `src/App.tsx:286-509`
- **Description:** The `MainSwitcher` component allows any visitor to switch the application state to `super_admin` or `salon_app` simply by clicking a button in the UI. There is no server validation, no password or OTP challenge, and no session token verification.
- **Impact:** Any public visitor can access platform administrative functions, view all salons' revenues, alter user permissions, ban users, and access system logs.
- **Remediation Plan (Phase 2 & 5):** Contain the persona switcher strictly as an explicit **Interactive Demo Switcher** with a prominent visual badge when `DEMO_MODE=true`. In production mode, route personas to `/admin/login`, `/salon/login`, and public salon storefront URLs with server-validated session cookies / JWT headers.

---

### ISSUE-SEC-02: Client-Side Mock OTP with Predictable/Bypassed Code
- **Source Location:** `src/components/customer/BookingModal.tsx:154-173`
- **Description:** Customer phone verification executes entirely in the user's browser. The verification code is generated via `Math.floor(1000 + Math.random() * 9000)`, displayed openly in a notification toast, and accepts the static code `1234` unconditionally.
- **Impact:** Spoofed bookings can be submitted under arbitrary phone numbers without the phone owner's knowledge or consent.
- **Remediation Plan (Phase 2 & 7):** Create a secure server-side OTP generation and verification route (`/api/auth/otp/send` and `/api/auth/otp/verify`). Hash codes in memory/database with rate limiting (max 3 attempts, 120-second TTL), and send real SMS only when configured. In demo mode, clearly label the preview OTP.

---

### ISSUE-SEC-03: Plaintext API Keys & Merchant Credentials Exposed in Frontend Component
- **Source Location:** `src/components/views/SettingsView.tsx:23-26`
- **Description:** `SettingsView.tsx` hardcodes sample Kavenegar API keys and Zarinpal Merchant IDs into client state variables with a "Show Keys" button.
- **Impact:** Storing real credentials in client code leaks third-party provider accounts and creates catastrophic financial and communication compromise.
- **Remediation Plan (Phase 2 & 3):** All credentials must reside strictly on the server in `.env` or cloud secret managers. The client UI must only display masked indicators (`kav_***...3D`) and status checks (`Configured / Not Configured`).

---

### ISSUE-SEC-04: Multi-Tenant Data Leakage Across Salons
- **Source Location:** `src/components/views/SalonAppView.tsx:58-79`, `src/context/AdminContext.tsx:151`
- **Description:** The Salon Manager App selects the active salon via `currentSalonSlug` stored in global React state. Any user in the salon manager role can inspect and manipulate any other salon's appointments, revenues, and staff.
- **Impact:** Complete breach of tenant confidentiality between competing salon businesses.
- **Remediation Plan (Phase 4 & 5):** Enforce strict tenant isolation on the backend. When a salon manager authenticates, their verified session must bind to `req.user.salonId`. Every query must filter by `where salon_id = :authenticatedSalonId`.

---

## 2. Architectural & Data Persistence Gaps

### ISSUE-ARCH-01: Zero Data Persistence (Ephemeral React Memory)
- **Source Location:** `src/context/AdminContext.tsx:1-876`
- **Description:** All data (salons, bookings, transactions, users, logs) is stored in React `useState`. Any page refresh or browser restart completely wipes all newly created bookings, updated statuses, and configuration changes, resetting to `initialData.ts`.
- **Impact:** Cannot be deployed as a functioning product.
- **Remediation Plan (Phase 3 & 4):** Deploy a full-stack Node.js Express server (`server.ts`) with persistent database storage (PostgreSQL / SQLite / Cloud SQL / Firestore) and transactional data repositories.

---

### ISSUE-ARCH-02: Missing Server Entry Point and Background Worker
- **Source Location:** `package.json:6-12`
- **Description:** The app uses `"dev": "vite --port=3000 --host=0.0.0.0"`. `express` is listed in dependencies but is not invoked in any development script.
- **Impact:** No backend API routes (`/api/*`) can be served.
- **Remediation Plan (Phase 3):** Implement `server.ts` running Express, mounting Vite dev middleware (`vite.middlewares`) during development and static files in production, with `"dev": "tsx server.ts"`.

---

### ISSUE-ARCH-03: False Success Feedback on Infrastructure Operations
- **Source Location:** `src/context/AdminContext.tsx:664-691`
- **Description:** Actions like `flushRedisCache` and `runSystemDiagnostic` merely mutate local state variables (`setMetrics(...)`) and show a success toast claiming "FLUSHALL executed" even though no Redis or server infrastructure exists.
- **Impact:** Violates the non-negotiable rule: *"Never claim that a message was sent, a setting was saved, a server action succeeded, or data was persisted unless the real operation confirms it."*
- **Remediation Plan (Phase 2 & 9):** Replace false simulated ops with actual server health probes or explicit "Simulated Environment Mode" badges.

---

## 3. UI/UX & Responsive Observations

### ISSUE-UX-01: Floating Switcher Stacking Context on Ultra-Small Displays (<360px)
- **Source Location:** `src/App.tsx:334-364`
- **Description:** While the mobile floating pill switcher collapses cleanly at 375px-430px, on viewports narrower than 360px it can occasionally sit near bottom navigation bars.
- **Remediation Plan (Phase 11):** Ensure strict safe-area-inset and z-index layering with a drag/reposition affordance or complete tucking behind a hamburger menu.

---

## Phase 18 Remediation Ledger (2026-11-17)

| Baseline issue | Current status | Evidence |
| :--- | :--- | :--- |
| **ISSUE-SEC-01** Unauthenticated admin access via persona switcher | **REMEDIATED** | Server-verified session + `requirePlatformRole('super_admin')`; 401/403 RBAC integration tests; E2E super-admin journey incl. 403 for customers |
| **ISSUE-SEC-02** Client-side mock OTP with `1234` bypass | **REMEDIATED** | Server OTP (CSPRNG, HMAC at rest, TTL/cooldown/attempts, atomic consume); unit + integration + E2E real-OTP journeys. **Live SMS: BLOCKED on Kavenegar credentials** |
| **ISSUE-SEC-03** Plaintext API keys in client component | **REMEDIATED** | Supported Kavenegar/Zarinpal settings are stored encrypted in PostgreSQL; responses expose status flags only, never stored secret values. Environment variables remain an override/fallback. |
| **ISSUE-SEC-04** Cross-tenant data leakage | **REMEDIATED** | Membership-bound queries (`requireSalonMembership`); tenant-boundary HTTP tests |
| **ISSUE-ARCH-01** Zero persistence (React state) | **REMEDIATED** | PostgreSQL repositories and versioned migrations 001–011; latest CI real-PostgreSQL job passed. |
| **ISSUE-ARCH-02** Missing server entry point | **REMEDIATED** | `npm run dev` = Express + Vite middleware; `npm start` = production static serving; CI jobs wired |
| **ISSUE-ARCH-03** False success feedback on infrastructure ops | **REMEDIATED** | Health probes are real (`/api/health/ready` DB probe); simulated ops labeled; fail-closed DB errors (503) |
| **ISSUE-UX-01** Floating switcher on ultra-small displays | **REMEDIATED** | Persona switch moved into the environment strip (UI track); overflow asserted at 360px in E2E |

## Current implementation updates (verified 2026-12-03)

The following updates are now on `main`. The implementation checkpoint
[CI Run 47093663587](https://github.com/MehdiGhouryani/Salon_management/actions/runs/47093663587)
passed all five jobs on commit `4e2c5b0`; a direct-share-link E2E regression has since been added on the current main tip and is under a fresh CI run:

- Salon dashboard metrics are mapped from the server's nested `metrics` object; the daily list consumes the complete target-day set and the bounded next-10 queue. Collected and pending collection revenue are displayed separately.
- Appointment search by client name, phone or tracking code is applied in the repository before `LIMIT/OFFSET`; the count query uses the same filters.
- Staff-service assignment validates both entities belong to the same salon, bulk changes and their audit record share a transaction, and the staff roster loads service mappings in one batch query.
- Daily theoretical capacity uses each active specialist's effective schedule (staff-specific hours override salon-wide hours); the 60-minute slot estimate is calculated per specialist, with no fallback capacity when the active roster is empty.
- Salon online-booking and SMS-notification preferences persist in PostgreSQL (migration 015); disabling online booking is enforced by the availability and public-booking APIs, not only by hiding website buttons.
- Salon share links, SEO canonical links and QR use one `/salon/:slug` route. The former fake QR-like graphic was replaced with a QR image encoding the actual public URL; QR image generation currently depends on QRServer and an internet connection.
- Latest fully verified code checkpoint: all five CI jobs passed, including 40 real-PostgreSQL tests. A direct `/salon/kazhal` browser regression was added after that checkpoint and is being re-verified.

## Current open items (reviewed 2026-12-01)

| Item | Current status / next evidence |
| :--- | :--- |
| Live Kavenegar SMS delivery | **NOT VERIFIED** — requires an operator account, valid API key, approved template and credit; production fails closed without a working provider. |
| Zarinpal provider verification | **IMPLEMENTED IN CODE, NOT VERIFIED WITH AN OPERATOR ACCOUNT** — request, verify, callback and payment-ledger paths exist; complete a sandbox/live round trip with operator credentials before accepting real payments. |
| Bulk SMS dispatch, retries and template administration | **PARTIALLY IMPLEMENTED** — PostgreSQL campaigns/recipients, campaign creation, manual batches of 10 and retry for eligible failed recipients exist. No automatic worker/scheduler exists; production template editing and confirmed carrier-delivery reporting are not complete. Kavenegar credentials are required for live sends. |
| Infrastructure telemetry | **PARTIAL** — `/api/admin/operations/metrics` returns real process uptime/RSS/Heap, system memory/load average and DB readiness/latency. OverviewView uses real platform counts, total appointments, current-month confirmed/completed booking revenue and active staff aggregates. SMS delivery and ticket summaries still lack aggregate APIs. CPU percentage, Redis, WebSocket counts, SMS queue metrics and live logs are not implemented; Demo-only sample data stays hidden in Production. |
| Platform-wide firewall and session administration | **NOT IMPLEMENTED** — SecurityView reads audit events and manages sessions of the authenticated account; no platform-wide IP blacklist/global-session API exists. |
| Screen-reader and physical-device accessibility | **NOT TESTED MANUALLY** — automated axe/contrast and responsive checks exist; NVDA/VoiceOver and physical devices remain release prerequisites. |
| Docker image and container startup | **NOT VERIFIED** — the production dependency tree and server boot have prior evidence, but a complete Docker build/container smoke test remains required. |
| Staging and production deployment | **NOT DEPLOYED** — managed PostgreSQL, hosting, domain/TLS, provider credentials, backup/restore verification and staging smoke test are operator actions. |
| picomatch build-toolchain advisory | **ACCEPTED P3 RISK, DEV TOOLCHAIN ONLY** — tracked in the Phase 19 analysis; re-check the upstream advisory and dependency tree during a future dependency audit. |

**QR delivery dependency:** QR images are generated by an external service from the public salon URL only. The URL contains no customer or staff PII, but the image endpoint needs internet and is a third-party availability dependency; consider a self-hosted QR library before a deployment that must operate independently of that service.

The API rate limiter is not an open “in-memory only” gap: PostgreSQL-backed
rate-limit buckets were implemented in migration 006. The in-memory Map is only
the no-database development/test fallback. Likewise, Zarinpal subscription
payment code exists; the remaining gap is provider-side operational verification,
not absence of all payment code.
