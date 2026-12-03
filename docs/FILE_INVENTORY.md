# NobatAra — File Inventory & Component Directory

**Audit Date:** 2026-12-03  
**Status:** Current source map; historical roadmap notes are marked as history  

## 1. Project Root & Configuration Files

| File | Purpose | Modification Plan in Roadmap |
| :--- | :--- | :--- |
| `index.html` | HTML entry point, Persian typography (Vazirmatn), meta tags | Retain & ensure PWA meta tags & title consistency |
| `package.json` | Dependencies, devDependencies, and scripts | Current: dev/start run the unified Express/Vite server via tsx |
| `vite.config.ts` | Vite configuration with `@tailwindcss/vite` and `@vitejs/plugin-react` | Retain port 3000 & alias setup |
| `tsconfig.json` | TypeScript configuration | Retain strict ES2022 setup |
| `metadata.json` | AI Studio applet metadata | Retain application name & description |
| `.gitignore` | Git exclusion rules | Ensure `node_modules`, `dist`, `.env` are excluded |

---

## 2. Core Application Shell & Providers

| File | Purpose | Roadmap Role |
| :--- | :--- | :--- |
| `src/main.tsx` | React 19 DOM Root Mount | Entry mount |
| `src/App.tsx` | App shell, Persona router, Admin category tabs | Current app shell; server-verified persona access in Production |
| `src/context/ThemeContext.tsx` | Theme state (light / dark) with CSS class synchronization | Retain; provides tokens |
| `src/context/AdminContext.tsx` | Compatibility facade composing AuthContext, UIContext and DataContext | Retained to keep existing consumers stable; new server-backed operations should use bounded API hooks/contexts rather than grow this facade |
| `src/types/admin.ts` | Central TypeScript interfaces & enums | Evolve with strict API response contracts and DB schema types |
| `src/index.css` | Tailwind v4 import, custom theme variables, scrollbar styling | Centralized design tokens |
| `src/utils/formatters.ts` | Persian numbers, currency, date, and masking utilities | Retain & expand for ISO-8601 to Jalali conversion |
| `src/utils/salonUrl.ts` | Canonical `/salon/:slug` URL/path builder used by share links, SEO and QR | Keep one source of truth for public salon URLs |
| `src/utils/clipboard.ts` | Shared clipboard helper; reports success only after browser confirmation | Reuse for user-facing copy actions and cover success/denial in unit tests |

---

## 3. Mock Data Layer (Phase 0 Baseline)

| File | Purpose | Roadmap Role |
| :--- | :--- | :--- |
| `src/mock/initialData.ts` | Static fixtures for salons, users, transactions, dispatch messages, audit logs, and tickets | Isolate strictly as Demo Seed fixtures (`DEMO_MODE=true` only) |
| `src/mock/salonDirectoryData.ts` | Static fixtures for salon services, staff, working hours, and banner presets | Isolate as initial seed data for database migrations |

---

## 4. Persona 1: Customer Reservation Website

| File | Purpose | Roadmap Role |
| :--- | :--- | :--- |
| `src/components/customer/SalonWebsiteView.tsx` | Public salon landing page, category chips, service search | Server-backed public salon directory and storefront data |
| `src/components/customer/BookingModal.tsx` | 3-step booking flow (Service -> Time -> OTP -> Done) | Real availability, booking-verification OTP/grant and POST /api/public/bookings |
| `src/components/customer/BookingReceiptModal.tsx` | Digital booking receipt and tracking-code copy | Tracking-code copy reports success only after Clipboard API confirmation; shows manual-copy guidance on denial |
| `src/components/customer/CustomerSiteDrawer.tsx` | Mobile side drawer for salon info and active booking lookup | Retain responsive drawer behavior |
| `src/components/customer/MyBookingsDrawer.tsx` | Client active/past booking history drawer | Reads authenticated customer booking history from the public booking API |
| `src/components/common/SalonQrModal.tsx` | Real QR image encoding the canonical public salon URL, plus copy/share/download actions | External QRServer image endpoint; consider self-hosting for independence |

---

## 5. Persona 2: Salon Manager App

| File | Purpose | Roadmap Role |
| :--- | :--- | :--- |
| `src/components/views/SalonAppView.tsx` | Salon operations shell, daily queue, bottom sheets, showcase editing and plan upgrade | Salon identity/preferences use tenant-scoped APIs; public-booking policy is server-enforced; salon-link copy uses confirmed clipboard writes |

---

## 5A. Salon API Route Modules

| `server/routes/salon.ts` | Tenant profile and dashboard plus protected child-router mounting | Parent applies CSRF and tenant membership gates before dispatching any salon operation |
| `server/routes/salonAppointments.ts` | Salon appointment listing/details, walk-in creation, and appointment status operations | Child router with `mergeParams`; parent tenant/CSRF gates and endpoint permissions retained |
| `server/routes/salonCustomers.ts` | Salon customer directory, profiles, and customer-related records | Child router with `mergeParams`; parent tenant/CSRF gates and endpoint permissions retained |
| `server/routes/salonServices.ts` | Salon service listing and service CRUD | Child router with `mergeParams`; parent tenant/CSRF gates and endpoint permissions retained |
| `server/routes/salonStaff.ts` | Salon staff listing, creation, updates, and staff access operations | Child router with `mergeParams`; parent tenant/CSRF gates and endpoint permissions retained |
| `server/routes/salonSchedule.ts` | Salon working-hours and schedule exception operations | Child router with `mergeParams`; parent tenant/CSRF gates and endpoint permissions retained |
| `server/routes/salonSupport.ts` | Salon-owned ticket list, creation and replies | Child router under `/api/salon/:salonId/support/*`; owner/manager permission and tenant scoping |
| `server/routes/salonSubscription.ts` | Salon subscription summary and checkout | Child router under `/api/salon/:salonId/subscription*`; owner/manager permission and checkout rate limit |

## 5B. Super-admin API Route Modules

| File | Purpose | Security / Route Boundary |
| :--- | :--- | :--- |
| `server/routes/admin.ts` | Platform aggregates, audit logs, and subscription overview | Parent `/api/admin` router applies session authentication and the `super_admin` role gate |
| `server/routes/adminSalons.ts` | Platform salon listing, operational aggregates, and audited status changes | Child router mounted under the protected admin parent; rate limits and transaction/audit behavior retained |
| `server/routes/adminUsers.ts` | Platform user listing, status changes, and role governance | Child router mounted under the protected admin parent; self/last-super-admin guards, rate limits, and transaction/audit behavior retained |
| `server/routes/adminSupport.ts` | Platform support-ticket listing, replies, and status changes | Child router mounted beneath the protected admin parent; audit logging and reply rate limit retained |
| `server/routes/adminIntegrations.ts` | Kavenegar/Zarinpal integration status and credential updates | Child router mounted beneath the protected admin parent; encrypted settings, audit logging, and save rate limit retained |

## 6. Persona 3: Super Admin Console

| File | Purpose | Roadmap Role |
| :--- | :--- | :--- |
| `src/components/views/OverviewView.tsx` | Platform KPIs, pending-salon decision queue, system health indicators | Decision queue appears directly after top KPIs and before finance/trend sections; production metrics remain server-backed and Demo series stay labeled |
| `src/components/views/BusinessesViewDrawer.tsx` | Salon detail side drawer, operational facts, and delegated status/plan/note actions | Presentational child; parent owns data and action handlers; monitoring-note writes remain disabled in Production |
| `src/components/views/BusinessesViewModals.tsx` | Add-salon form and plan-change modal rendering | Controlled by BusinessesView; API/data mutations remain in the parent view |
| `src/components/views/BusinessesViewResults.tsx` | Salon card-grid and table results with pagination | Presentational child; filters, sort state, data, and mutations remain in BusinessesView |
| `src/components/views/BusinessesView.tsx` | Salons management table, approval/suspension workflows | Server-backed /api/admin/salons with audited status changes |
| `src/components/views/UsersViewModals.tsx` | Mobile user action sheet and role-edit modal | Presentational child; user selection, status/role API calls, and modal state remain in UsersView |
| `src/components/views/UsersView.tsx` | User list, role management, 2FA toggle | Server-backed /api/admin/users with audited role/status changes |
| `src/components/views/SubscriptionsView.tsx` | Plan tiers, pricing, B2B payment history | Reads /api/admin/subscriptions/overview and payment ledger data |
| `src/components/views/MessagesView.tsx` | SMS campaign queue and dispatch controls | Production uses persisted campaigns and manual 10-recipient batches; automatic worker and operational template editing remain unfinished |
| `src/components/views/OperationsView.tsx` | System metrics, Redis cache flush, diagnostic checks | Production reads `/api/admin/operations/metrics` for real process/system memory, uptime, load average and DB health; CPU percentage, Redis, WebSocket and live logs remain unimplemented |
| `src/components/views/SecurityView.tsx` | Audit logs, active session termination, IP firewall blacklist | Audit logs and authenticated-account sessions are real; global firewall/session APIs are unfinished |
| `src/components/views/SettingsView.tsx` | Supported Kavenegar/Zarinpal provider settings are entered by super-admin and encrypted server-side |
| `src/components/views/SalonSimulatorView.tsx` | Companion simulator embedded in the admin panel | Retain as an admin preview tool |

---

## 7. Common Reusable UI Components

The former ConfirmModal, Card and ErrorState primitives and unused barrel files were removed in the 2026-11-19 verified cleanup; do not recreate them without a concrete consumer.

| File | Purpose | Roadmap Role |
| :--- | :--- | :--- |
| `src/components/common/Header.tsx` | Context header, command search, notifications and actions | Production notification dropdown hides Demo fixtures; demo alert rows are keyboard-accessible buttons; live notification aggregation remains unconnected |
| `src/components/common/Sidebar.tsx` | Admin sidebar with badge counters and collapsible state | Retain |
| `src/components/common/CommandPalette.tsx` | Global command search (`Ctrl+K`) | Retain |
| `src/components/common/ShortcutsModal.tsx` | Keyboard shortcut help modal | Retain |
| `src/components/common/ThemeToggle.tsx` | Segmented and icon theme switchers | Retain |
| `src/components/common/ToastContainer.tsx` | Toast notification container with auto-dismiss | Retain |



---

## 2026-11-19 — Verified cleanup update

- Removed unused repository/database/UI barrel files that had no import consumers.
- Removed unused UI primitives `Card` and `ErrorState`, the unused `maskApiKey` helper, and the never-opened `ConfirmModal` state/component.
- Removed the unreferenced `paymentRecordRepository`; payment ledger writes and reporting remain in the active subscription/payment flow.
- Consolidated historical UI/UX phase notes from `src/docs/` into `docs/UI_UX_IMPLEMENTATION_ARCHIVE.md`. Documentation no longer lives under the application source tree.
- Moved shared phone normalization and front-end booking/time helpers into `src/utils/`, removing customer-page imports from the salon component directory. Generic monetary formatting now has one implementation (`formatNumber`).
